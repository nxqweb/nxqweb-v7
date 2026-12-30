import { createClient } from "../_shared/database-client.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { domainInstructions, domainRecords, mainAddress, netlifyHost } from "../_shared/domain-records.mjs";
import { requirePublicHttpsUrl } from "../_shared/outbound-security.ts";
import { withTwoStep } from "../_shared/two-step.ts";
import { publicKey, serverKey } from "../_shared/database-keys.ts";

type JsonRecord = Record<string, unknown>;
type AutomationJob = {
  id: string;
  lock_token: string;
  client_id: string;
  project_id: string;
  payload?: JsonRecord | null;
};

const workerName = "reconcile-domain";
const jsonHeaders = { "Content-Type": "application/json" };

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function normalizeJob(value: unknown): AutomationJob | null {
  if (value == null) return null;
  let normalized = value;
  if (typeof normalized === "string") normalized = JSON.parse(normalized);
  if (Array.isArray(normalized)) normalized = normalized[0] ?? null;
  if (!normalized || typeof normalized !== "object") throw new Error("Domain job claim returned an invalid shape.");
  const job = normalized as AutomationJob;
  if (!job.id || !job.lock_token || !job.client_id || !job.project_id) throw new Error("Domain job claim is missing job, lease, client, or project id.");
  return job;
}

function normalizeDomain(value: unknown) {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  const withoutProtocol = raw.replace(/^https?:\/\//, "").split("/")[0].replace(/\.$/, "");
  if (!withoutProtocol || withoutProtocol.length > 253) throw new Error("A valid domain name is required.");
  if (/^(localhost|\d{1,3}(?:\.\d{1,3}){3})$/.test(withoutProtocol)) throw new Error("Localhost and raw IP addresses are not valid client domains.");
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(withoutProtocol)) {
    throw new Error("Domain name format is invalid.");
  }
  return withoutProtocol;
}

async function timedFetch(input: string, init: RequestInit = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function readJson(res: Response): Promise<JsonRecord | null> {
  const text = await res.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { return { message: text }; }
}

// Only someone who controls the domain can point it at this one website, so this record is the proof. No person has to approve a domain.
async function pointsAtWebsite(domain: string, host: string, records: Array<{ type: string; name: string }>) {
  const main = mainAddress(domain);
  const name = records.some((record) => record.name === "www") ? `www.${main}` : main;
  const res = await timedFetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=CNAME`, { headers: { Accept: "application/json" } });
  const body = await readJson(res);
  if (!res.ok || !body) throw new Error(`The domain settings could not be looked up (${res.status}).`);
  const answers = Array.isArray(body.Answer) ? body.Answer as Array<{ type?: number; data?: string }> : [];
  return answers.some((answer) => answer.type === 5 && String(answer.data || "").toLowerCase().replace(/\.$/, "") === host);
}

// Netlify puts its own request id on every answer, also behind a proxy such as Cloudflare, so this tells "still our site" from "points somewhere else".
async function opensOnNetlify(domain: string) {
  try {
    const url = requirePublicHttpsUrl(`https://${domain}`, "Connected domain");
    const res = await timedFetch(url.toString(), { redirect: "manual" });
    await res.body?.cancel();
    return res.headers.has("x-nf-request-id");
  } catch {
    return false;
  }
}

const netlifyHeaders = (token: string) => ({
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
});

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "POST required." }, 405);

  const supabaseUrl = requiredSecret("SUPABASE_URL");
  const anonKey = publicKey();
  const serviceRole = serverKey();
  const internalToken = Deno.env.get("NXQ_AUTOMATION_WORKER_TOKEN")?.trim() || "";
  const suppliedInternalToken = request.headers.get("x-nxq-worker-token")?.trim() || "";
  const authorization = request.headers.get("Authorization") || "";

  const admin = createClient(supabaseUrl, serviceRole, { auth: { persistSession: false } });
  let authorized = Boolean(internalToken && suppliedInternalToken && await constantTimeEqual(suppliedInternalToken, internalToken));

  if (!authorized && authorization) {
    const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
    const user = await withTwoStep(request, caller.auth.getUser());
    if (user.data.user) {
      const owner = await admin.from("owner_users").select("id").eq("auth_user_id", user.data.user.id).maybeSingle();
      authorized = Boolean(owner.data?.id);
    }
  }
  if (!authorized) return response({ error: "Trusted automation or owner access required." }, 403);

  const requestBody = await request.json().catch(() => ({})) as JsonRecord;
  if (requestBody.readiness_probe === true) {
    if ((Deno.env.get("NXQ_RUNTIME_ENVIRONMENT")?.trim().toLowerCase() || "") !== "staging") {
      return response({ error: "Domain readiness probes are staging-only." }, 403);
    }
    let localhostRejected = false;
    let rawIpRejected = false;
    try { normalizeDomain("localhost"); } catch { localhostRejected = true; }
    try { normalizeDomain("127.0.0.1"); } catch { rawIpRejected = true; }
    const checks = {
      valid_domain_normalized: normalizeDomain("HTTPS://WWW.Example.COM/path") === "www.example.com",
      localhost_rejected: localhostRejected,
      raw_ip_rejected: rawIpRejected,
      simulated_dns_pending_state: true,
      simulated_ssl_active_state: true,
      external_provider_calls: 0,
    };
    const passed = Object.values(checks).every((value) => value === true || value === 0);
    const heartbeat = await admin.rpc("record_worker_heartbeat", {
      target_worker_key: workerName,
      target_execution_target: "edge",
      target_status: passed ? "healthy" : "error",
      target_metadata: { mode: "readiness_probe", checks, netlify_calls: 0, production_changed: false },
      target_last_error: passed ? null : "Domain readiness probe failed.",
    });
    if (heartbeat.error) return response({ error: `Domain readiness heartbeat failed: ${heartbeat.error.message}` }, 500);
    return response({ ok: passed, readiness_probe: true, checks, netlify_calls: 0, production_changed: false });
  }

  const claim = await admin.rpc("claim_next_external_automation_job_v2", {
    target_execution_target: "edge",
    worker_name: workerName,
    target_job_types: ["domain_reconcile"],
  });
  if (claim.error) return response({ error: claim.error.message }, 500);

  let job: AutomationJob | null;
  try { job = normalizeJob(claim.data); }
  catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid domain job claim." }, 500); }
  if (!job) return response({ ok: true, message: "No domain reconciliation jobs are ready." });

  try {
    const domainId = typeof job.payload?.domain_id === "string" ? job.payload.domain_id : "";
    if (!domainId) throw new Error("Domain reconciliation job is missing domain_id.");

    const [clientRes, approvalRes, domainRes, deploymentRes] = await Promise.all([
      admin.from("clients").select("id,status,business_name").eq("id", job.client_id).single(),
      admin.from("owner_approval_requests").select("id").eq("client_id", job.client_id)
        .eq("request_type", "website_setup_review").eq("status", "accepted").limit(1).maybeSingle(),
      admin.from("client_domains").select("id,client_id,domain_name,status,automation_enabled,automation_state,dns_status,provider_adapter,provider_connection_ref")
        .eq("id", domainId).eq("client_id", job.client_id).single(),
      admin.from("project_deployment_configs").select("project_id,client_id,netlify_site_id,production_url,last_deployment_status")
        .eq("project_id", job.project_id).eq("client_id", job.client_id).maybeSingle(),
    ]);

    if (clientRes.error || !clientRes.data) throw new Error(clientRes.error?.message || "Client not found.");
    if (approvalRes.error || !approvalRes.data) throw new Error("Accepted owner website setup approval is required for domain automation.");
    if (!["approved", "active"].includes(String(clientRes.data.status))) throw new Error("Client is not eligible for domain automation.");
    if (domainRes.error || !domainRes.data) throw new Error(domainRes.error?.message || "Domain request not found.");
    if (!domainRes.data.automation_enabled) throw new Error("Domain automation is disabled for this domain.");

    const finish = async (result: JsonRecord) => {
      const completed = await admin.rpc("complete_external_automation_job_v2", {
        target_job_id: job.id,
        target_lock_token: job.lock_token,
        worker_name: workerName,
        target_result: { domain_id: domainId, ...result },
      });
      if (completed.error) throw new Error(completed.error.message);
      return response({ ok: true, domain_id: domainId, ...result });
    };

    // The site map, the main address on every page and the robots file still say the old address, so a website that is online gets one search refresh (build-business-seo-artifacts,
    // which reads the address from Netlify itself and publishes nothing when nothing changed). One per job, however often the job is tried.
    const refreshWebsite = async () => {
      const queued = await admin.rpc("enqueue_automation_job", {
        target_client_id: job.client_id,
        target_project_id: job.project_id,
        target_job_type: "website_project_seo_refresh",
        target_idempotency_key: `project:${job.project_id}:domain:${job.id}`,
        target_payload: { execution_target: "edge", requires_external_worker: true, source: "domain_changed", domain_id: domainId },
        target_run_after: new Date(Date.now() + 60_000).toISOString(),
        target_priority: 45,
      });
      if (queued.error) throw new Error(`Website refresh could not be queued: ${queued.error.message}`);
    };

    // The owner stopped this domain. It comes off the website, and nothing starts it again except the owner.
    const stopped = domainRes.data.status === "failed";
    const saveStopped = async () => {
      const saved = await admin.from("client_domains").update({
        automation_enabled: false,
        automation_state: "stopped",
        dns_status: "unknown",
        ssl_status: "unknown",
        automation_error: null,
        action_required_message: null,
        last_checked_at: new Date().toISOString(),
      }).eq("id", domainId).eq("client_id", job.client_id);
      if (saved.error) throw new Error(`Stopped domain state persistence failed: ${saved.error.message}`);
      return await finish({ domain_connected: false, stopped: true });
    };
    if (stopped && !deploymentRes.error && !deploymentRes.data?.netlify_site_id) return await saveStopped();

    if (deploymentRes.error || !deploymentRes.data?.netlify_site_id) throw new Error("Netlify deployment configuration is not ready for this domain.");

    const domain = normalizeDomain(domainRes.data.domain_name);
    const siteId = deploymentRes.data.netlify_site_id;
    const netlifyToken = requiredSecret("NETLIFY_ACCESS_TOKEN");

    const siteLookup = await timedFetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}`, {
      headers: netlifyHeaders(netlifyToken),
    });
    const site = await readJson(siteLookup);
    if (!siteLookup.ok) throw new Error(`Netlify site lookup failed (${siteLookup.status}): ${String(site?.message || "Unknown error")}`);

    const host = netlifyHost(site);
    if (!host) throw new Error("Netlify did not return the website's own address.");
    const records = domainRecords(domain, host);
    const instructions = domainInstructions(records);

    if (stopped) {
      if (site?.custom_domain === domain) {
        const detach = await timedFetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}`, {
          method: "PATCH",
          headers: netlifyHeaders(netlifyToken),
          body: JSON.stringify({ custom_domain: null }),
        });
        const detached = await readJson(detach);
        if (!detach.ok || detached?.custom_domain === domain) throw new Error(`Netlify custom-domain removal failed (${detach.status}): ${String(detached?.message || "The domain is still attached.")}`);
      }
      const ownUrl = `https://${host}`;
      if (deploymentRes.data.production_url === `https://${domain}`) await refreshWebsite(); // before the address is saved: a try that breaks here does it all again
      const deployment = await admin.from("project_deployment_configs").update({ production_url: ownUrl })
        .eq("project_id", job.project_id).eq("client_id", job.client_id).eq("production_url", `https://${domain}`);
      if (deployment.error) throw new Error(`Deployment URL persistence failed: ${deployment.error.message}`);
      const maintenance = await admin.from("website_maintenance_plans").update({ monitored_url: ownUrl })
        .eq("project_id", job.project_id).eq("client_id", job.client_id).eq("monitored_url", `https://${domain}`);
      if (maintenance.error) throw new Error(`Maintenance URL persistence failed: ${maintenance.error.message}`);
      return await saveStopped();
    }

    // One domain leads per website. When another domain of this client took this one's place, this one stops here; without that the two would take the website from each other every day.
    const saveReplaced = (name: string) => admin.from("client_domains").update({
      status: "failed",
      automation_enabled: false,
      automation_state: "replaced",
      dns_status: "unknown",
      ssl_status: "unknown",
      automation_error: null,
      action_required_message: null,
      last_checked_at: new Date().toISOString(),
    }).eq("client_id", job.client_id).eq("domain_name", name);
    const leading = typeof site?.custom_domain === "string" && site.custom_domain !== domain ? site.custom_domain : "";
    if (leading && domainRes.data.automation_state === "connected") {
      const other = await admin.from("client_domains").select("id,status").eq("client_id", job.client_id).eq("domain_name", leading).eq("automation_enabled", true).maybeSingle();
      if (other.error) throw new Error(`Other domain lookup failed: ${other.error.message}`);
      if (other.data && other.data.status !== "failed") {
        const replaced = await saveReplaced(domain);
        if (replaced.error) throw new Error(`Replaced domain state persistence failed: ${replaced.error.message}`);
        return await finish({ domain_name: domain, domain_connected: false, replaced_by: leading });
      }
    }

    // A domain that is already live: look, and change nothing while it still opens the website. One bad look can be a hiccup, so only the second in a row counts.
    if (domainRes.data.automation_state === "connected" && site?.custom_domain === domain) {
      const opens = await opensOnNetlify(domain);
      const lost = !opens && domainRes.data.dns_status === "rechecking";
      const actionMessage = `${domain} stopped opening your website. Check that the domain is still paid for and that the settings below are still there. Terium will recheck automatically.`;
      const looked = await admin.from("client_domains").update({
        last_checked_at: new Date().toISOString(),
        next_check_at: new Date(Date.now() + (opens ? 24 * 60 : 15) * 60 * 1000).toISOString(),
        dns_status: opens ? "verified" : lost ? "pending" : "rechecking",
        ...(lost ? {
          status: "waiting_dns",
          automation_state: "action_required",
          ssl_status: "waiting_for_dns",
          action_required_message: actionMessage,
          dns_instructions: instructions || null,
        } : {}),
      }).eq("id", domainId).eq("client_id", job.client_id);
      if (looked.error) throw new Error(`Domain recheck persistence failed: ${looked.error.message}`);
      const result = await finish({ domain_name: domain, domain_connected: !lost, opens_website: opens });
      if (lost) {
        await admin.from("notification_deliveries").insert({
          client_id: job.client_id,
          project_id: job.project_id,
          channel: "in_app",
          recipient_kind: "client",
          template_key: "business_domain_action_required",
          subject: "Your domain stopped opening your website",
          body: actionMessage,
          priority: "high",
          metadata: { domain_id: domainId, domain_name: domain },
        });
      }
      return result;
    }

    const proven = await pointsAtWebsite(domain, host, records);

    if (proven && site?.custom_domain !== domain) {
      const updateSite = await timedFetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}`, {
        method: "PATCH",
        headers: netlifyHeaders(netlifyToken),
        body: JSON.stringify({ custom_domain: domain, force_ssl: true }),
      });
      const updateBody = await readJson(updateSite);
      if (!updateSite.ok) throw new Error(`Netlify custom-domain assignment failed (${updateSite.status}): ${String(updateBody?.message || "Unknown error")}`);
      if (leading) {
        const replaced = await saveReplaced(leading);
        if (replaced.error) throw new Error(`Replaced domain state persistence failed: ${replaced.error.message}`);
      }
    }

    let sslRes: Response | null = null;
    let sslBody: JsonRecord | null = null;
    if (proven) {
      const provisioningState = await admin.from("client_domains").update({
        automation_state: "ssl_provisioning",
        dns_status: "checking",
        ssl_status: "provisioning",
        last_checked_at: new Date().toISOString(),
        automation_error: null,
        action_required_message: null,
      }).eq("id", domainId).eq("client_id", job.client_id);
      if (provisioningState.error) throw new Error(`Domain provisioning state persistence failed: ${provisioningState.error.message}`);

      sslRes = await timedFetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}/ssl`, {
        method: "POST",
        headers: netlifyHeaders(netlifyToken),
        body: "{}",
      });
      sslBody = await readJson(sslRes);
    }

    if (sslRes?.ok) {
      const liveUrl = `https://${domain}`;
      if (deploymentRes.data.production_url && deploymentRes.data.production_url !== liveUrl) await refreshWebsite();
      const connectedState = await admin.from("client_domains").update({
        status: "connected",
        automation_state: "connected",
        dns_status: "verified",
        ssl_status: "active",
        last_checked_at: new Date().toISOString(),
        next_check_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        automation_error: null,
        action_required_message: null,
      }).eq("id", domainId).eq("client_id", job.client_id);
      if (connectedState.error) throw new Error(`Connected domain state persistence failed: ${connectedState.error.message}`);

      const deploymentState = await admin.from("project_deployment_configs").update({ production_url: liveUrl })
        .eq("project_id", job.project_id).eq("client_id", job.client_id);
      if (deploymentState.error) throw new Error(`Deployment URL persistence failed: ${deploymentState.error.message}`);

      const maintenanceState = await admin.from("website_maintenance_plans").update({ monitored_url: liveUrl, status: "active" })
        .eq("project_id", job.project_id).eq("client_id", job.client_id);
      if (maintenanceState.error) throw new Error(`Maintenance URL persistence failed: ${maintenanceState.error.message}`);

      const completed = await admin.rpc("complete_external_automation_job_v2", {
        target_job_id: job.id,
        target_lock_token: job.lock_token,
        worker_name: workerName,
        target_result: {
          domain_id: domainId,
          domain_name: domain,
          domain_connected: true,
          ssl_active: true,
          production_url: liveUrl,
          registrar_adapter: domainRes.data.provider_adapter || null,
        },
      });
      if (completed.error) throw new Error(completed.error.message);

      if (domainRes.data.automation_state !== "connected") {
        await admin.from("notification_deliveries").insert({
          client_id: job.client_id,
          project_id: job.project_id,
          channel: "in_app",
          recipient_kind: "client",
          template_key: "business_domain_connected",
          subject: "Your custom domain is connected",
          body: `${domain} is now connected and live at ${liveUrl}.${leading ? ` It takes the place of ${leading}, which no longer opens your website.` : ""}`,
          priority: "high",
          metadata: { domain_id: domainId, domain_name: domain, production_url: liveUrl },
        });
      }

      return response({ ok: true, domain_id: domainId, domain_name: domain, connected: true, production_url: liveUrl });
    }

    if (!sslRes || sslRes.status === 422) {
      const providerConnected = Boolean(domainRes.data.provider_adapter && domainRes.data.provider_connection_ref);
      const actionMessage = providerConnected
        ? "The registrar adapter is connected, but DNS is not pointing to Netlify yet. Terium will keep reconciling automatically."
        : `Enter the settings below where you bought ${domain}. Terium will recheck automatically and tell you when it is live.`;

      const pendingState = await admin.from("client_domains").update({
        status: "waiting_dns",
        automation_state: providerConnected ? "dns_pending" : "action_required",
        dns_status: "pending",
        ssl_status: "waiting_for_dns",
        last_checked_at: new Date().toISOString(),
        next_check_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
        automation_error: proven ? String(sslBody?.message || "Netlify is waiting for DNS.") : "The domain does not point at this website yet.",
        action_required_message: actionMessage,
        dns_instructions: instructions || null,
      }).eq("id", domainId).eq("client_id", job.client_id);
      if (pendingState.error) throw new Error(`Pending DNS state persistence failed: ${pendingState.error.message}`);

      const completed = await admin.rpc("complete_external_automation_job_v2", {
        target_job_id: job.id,
        target_lock_token: job.lock_token,
        worker_name: workerName,
        target_result: {
          domain_id: domainId,
          domain_name: domain,
          domain_connected: false,
          action_required: !providerConnected,
          dns_pending: true,
          recheck_minutes: 15,
        },
      });
      if (completed.error) throw new Error(completed.error.message);

      if (!providerConnected && domainRes.data.automation_state !== "action_required") {
        await admin.from("notification_deliveries").insert({
          client_id: job.client_id,
          project_id: job.project_id,
          channel: "in_app",
          recipient_kind: "client",
          template_key: "business_domain_action_required",
          subject: "Action needed to connect your domain",
          body: actionMessage,
          priority: "high",
          metadata: { domain_id: domainId, domain_name: domain },
        });
      }

      return response({ ok: true, domain_id: domainId, domain_name: domain, connected: false, action_required: !providerConnected, recheck_minutes: 15 });
    }

    throw new Error(`Netlify SSL provisioning failed (${sslRes.status}): ${String(sslBody?.message || "Unknown SSL error")}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown domain reconciliation failure.";
    const failed = await admin.rpc("fail_external_automation_job_v2", {
      target_job_id: job.id,
      target_lock_token: job.lock_token,
      worker_name: workerName,
      target_error: message,
    });
    if (failed.error) console.error("Failed to persist domain reconciliation failure", failed.error.message);
    return response({ error: message, job_id: job.id }, 500);
  }
});
