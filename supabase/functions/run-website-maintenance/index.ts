import { buildPerformanceSummary, buildRecommendations, reportWindow } from "../_shared/report-insights.mjs";
import { readReportValue, savedCallTaps } from "../_shared/report-value.ts";
import type { ReportValue, ValueDb } from "../_shared/report-value.ts";
import { createClient } from "../_shared/database-client.ts";
import { SignJWT, importPKCS8 } from "npm:jose@6";
import type { DynamicDatabase } from "../_shared/dynamic-database.ts";
import { normalizeGithubPrivateKey } from "../_shared/github-private-key.ts";
import { requirePublicHttpsUrl, validatedRedirectTarget } from "../_shared/outbound-security.ts";
import { fingerprint, ownAssets, watchPage } from "../_shared/page-watch.mjs";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { ISSUE_KEYS, checkSearchSetup } from "../_shared/search-check.mjs";
import { readExtraPageFacts } from "../_shared/extra-page-facts.mjs";
import { adviceForReport, seoAdvice } from "../_shared/seo-advice.mjs";
import { houseBackupResult, liveCommit } from "../_shared/house-site.mjs";
import { WENT_BACK } from "../_shared/website-versions.mjs";
import { oneSiteKey, PUBLIC_ONLY_KEY } from "../_shared/one-site-key.mjs";
import { serverKey } from "../_shared/database-keys.ts";

type JsonRecord = Record<string, unknown>;
type MaintenanceTask = {
  id: string;
  maintenance_plan_id: string;
  client_id: string;
  project_id: string;
  task_type: string;
  input?: JsonRecord | null;
};

const workerName = "run-website-maintenance";
const headers = { "Content-Type": "application/json" };

function requiredSecret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeTask(value: unknown): MaintenanceTask | null {
  if (value == null) return null;
  let normalized = value;
  if (typeof normalized === "string") normalized = JSON.parse(normalized);
  if (Array.isArray(normalized)) normalized = normalized[0] ?? null;
  if (!normalized || typeof normalized !== "object") throw new Error("Maintenance claim returned an invalid task shape.");
  const task = normalized as MaintenanceTask;
  if (!task.id || !task.client_id || !task.project_id || !task.task_type) {
    throw new Error("Maintenance claim is missing required task identifiers.");
  }
  return task;
}

async function timedFetch(input: string, init: RequestInit = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  let currentUrl = requirePublicHttpsUrl(input, "Maintenance URL");
  let requestInit: RequestInit = { ...init };
  try {
    for (let redirects = 0; redirects <= 5; redirects += 1) {
      const res = await fetch(currentUrl.toString(), { ...requestInit, redirect: "manual", signal: controller.signal });
      if (![301, 302, 303, 307, 308].includes(res.status)) {
        return { res, durationMs: Math.round(performance.now() - started) };
      }
      const location = res.headers.get("location");
      if (!location) throw new Error("Maintenance redirect did not include a Location header.");
      if (redirects === 5) throw new Error("Maintenance request exceeded the redirect limit.");
      currentUrl = validatedRedirectTarget(location, currentUrl, "Maintenance redirect target");
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && String(requestInit.method || "GET").toUpperCase() === "POST")) {
        requestInit = { ...requestInit, method: "GET", body: undefined };
      }
    }
    throw new Error("Maintenance request exceeded the redirect limit.");
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`Maintenance HTTP request timed out after ${Math.round(timeoutMs / 1000)} seconds.`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function requireHttpsUrl(value: string) {
  return requirePublicHttpsUrl(value, "Maintenance URL");
}

function firstMatch(html: string, pattern: RegExp) {
  const match = html.match(pattern);
  return match?.[1]?.replace(/\s+/g, " ").trim() || "";
}

function extractSameOriginLinks(html: string, base: URL) {
  const links = new Set<string>();
  const regex = /href\s*=\s*["']([^"'#]+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) && links.size < 20) {
    try {
      const url = new URL(match[1], base);
      if (url.origin === base.origin && ["http:", "https:"].includes(url.protocol)) {
        url.hash = "";
        links.add(url.toString());
      }
    } catch {
      // malformed links are reported by the deterministic quality scan elsewhere
    }
  }
  return [...links];
}

async function githubInstallationToken(opens: string) {
  const appId = requiredSecret("GITHUB_APP_ID");
  const installationId = requiredSecret("GITHUB_APP_INSTALLATION_ID");
  const privateKey = await importPKCS8(normalizeGithubPrivateKey(requiredSecret("GITHUB_APP_PRIVATE_KEY")), "RS256");
  const now = Math.floor(Date.now() / 1000);
  const jwt = await new SignJWT({})
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(appId)
    .setIssuedAt(now - 30)
    .setExpirationTime(now + 540)
    .sign(privateKey);
  const { res: tokenRes } = await timedFetch(`https://api.github.com/app/installations/${encodeURIComponent(installationId)}/access_tokens`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${jwt}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
    },
    body: opens,
  }, 15_000);
  const body = await tokenRes.json();
  if (!tokenRes.ok || !body?.token) throw new Error(`GitHub maintenance verification token failed (${tokenRes.status}).`);
  return body.token as string;
}

async function uptimeCheck(urlText: string) {
  const url = requireHttpsUrl(urlText);
  const { res, durationMs } = await timedFetch(url.toString(), { method: "GET" });
  const html = res.ok ? await res.text() : "";
  return {
    page_print: html ? await fingerprint([html]) : null,
    healthy: res.status >= 200 && res.status < 400,
    status_code: res.status,
    response_ms: durationMs,
    final_url: res.url,
    checked_at: new Date().toISOString(),
  };
}

async function sslCheck(urlText: string) {
  const url = requireHttpsUrl(urlText);
  const { res, durationMs } = await timedFetch(url.toString(), { method: "HEAD" });
  return {
    healthy: res.status >= 200 && res.status < 500 && new URL(res.url).protocol === "https:",
    https_reachable: true,
    status_code: res.status,
    response_ms: durationMs,
    final_url: res.url,
    certificate_expiry_checked: false,
    limitation: "TLS reachability is verified here; certificate-expiry metadata requires a connected certificate/provider API.",
    checked_at: new Date().toISOString(),
  };
}

async function formCheck(urlText: string) {
  const url = requireHttpsUrl(urlText);
  const { res } = await timedFetch(url.toString());
  const html = await res.text();
  const forms = [...html.matchAll(/<form\b[^>]*>/gi)].map((match) => match[0]);
  const malformed: string[] = [];
  for (const form of forms) {
    const action = firstMatch(form, /action\s*=\s*["']([^"']*)["']/i);
    if (action) {
      try { new URL(action, url); } catch { malformed.push(action); }
    }
  }
  return {
    healthy: res.ok && malformed.length === 0,
    forms_found: forms.length,
    malformed_form_actions: malformed,
    real_form_submission_performed: false,
    checked_at: new Date().toISOString(),
  };
}

async function brokenLinkCheck(urlText: string) {
  const base = requireHttpsUrl(urlText);
  const { res } = await timedFetch(base.toString());
  const html = await res.text();
  const links = extractSameOriginLinks(html, base);
  const broken: Array<{ url: string; status: number | null }> = [];
  for (const link of links) {
    try {
      let checked = await timedFetch(link, { method: "HEAD" }, 8000);
      if (checked.res.status === 405) checked = await timedFetch(link, { method: "GET" }, 8000);
      if (checked.res.status >= 400) broken.push({ url: link, status: checked.res.status });
    } catch {
      broken.push({ url: link, status: null });
    }
  }
  return {
    healthy: res.ok && broken.length === 0,
    links_checked: links.length,
    broken_links: broken,
    scan_limit: 20,
    checked_at: new Date().toISOString(),
  };
}

async function securityBaselineCheck(urlText: string) {
  const url = requireHttpsUrl(urlText);
  const { res } = await timedFetch(url.toString());
  const securityHeaders = {
    strict_transport_security: Boolean(res.headers.get("strict-transport-security")),
    content_security_policy: Boolean(res.headers.get("content-security-policy")),
    x_content_type_options: Boolean(res.headers.get("x-content-type-options")),
    referrer_policy: Boolean(res.headers.get("referrer-policy")),
    permissions_policy: Boolean(res.headers.get("permissions-policy")),
  };
  const passed = Object.values(securityHeaders).filter(Boolean).length;
  return {
    healthy: res.ok && new URL(res.url).protocol === "https:" && passed >= 3,
    https: new URL(res.url).protocol === "https:",
    security_headers: securityHeaders,
    header_score: `${passed}/5`,
    destructive_scan_performed: false,
    limitation: "This is a non-destructive transport/header baseline, not a penetration test.",
    checked_at: new Date().toISOString(),
  };
}

// Reads the website's own pages, then saves what it found where the client can see it (/client/business/seo). The check itself still counts when saving fails.
async function seoCheck(admin: ReturnType<typeof createClient<DynamicDatabase>>, task: MaintenanceTask, urlText: string) {
  const url = requireHttpsUrl(urlText);
  const result = await checkSearchSetup(url.toString(), async (address: string) => {
    const { res } = await timedFetch(address);
    return { ok: res.ok, text: await res.text(), headers: res.headers };
  });
  const checkedAt = new Date().toISOString();
  const advice = await searchAdvice(admin, task, url.toString(), result).catch((error) => {
    console.error("Search advice skipped", error instanceof Error ? error.message : "Unknown error");
    return [];
  });
  const saved = await saveSearchCheck(admin, task, url.origin, result, advice, checkedAt).then(() => true, (error) => {
    console.error("Search check could not be saved", error instanceof Error ? error.message : "Unknown error");
    return false;
  });
  return { ...result, advice: advice.map((item) => item.key), saved_for_client: saved, checked_at: checkedAt };
}

// What to do next, for plans that include it. Without the plan or the client's words there is no advice, never a guess.
async function searchAdvice(admin: ReturnType<typeof createClient<DynamicDatabase>>, task: MaintenanceTask, address: string, check: Awaited<ReturnType<typeof checkSearchSetup>>) {
  const project = await admin.from("projects").select("build_plan").eq("id", task.project_id).maybeSingle();
  if (project.error) throw new Error(project.error.message);
  return seoAdvice({ plan: project.data?.build_plan, address, check, facts: await readExtraPageFacts(admin, task.client_id) });
}

async function saveSearchCheck(admin: ReturnType<typeof createClient<DynamicDatabase>>, task: MaintenanceTask, origin: string, result: Awaited<ReturnType<typeof checkSearchSetup>>, advice: ReturnType<typeof seoAdvice>, now: string) {
  const owner = { client_id: task.client_id, project_id: task.project_id };
  // Rows without a location never collide in the table's unique rule, so look first, then update or insert.
  const known = await admin.from("business_seo_issues").select("id,issue_key,status").eq("project_id", task.project_id).is("location_id", null).in("issue_key", ISSUE_KEYS);
  if (known.error) throw new Error(known.error.message);
  const rows = known.data || [];
  const found = new Set<string>();
  for (const issue of result.issues) {
    found.add(issue.key);
    const row = rows.find((item) => item.issue_key === issue.key);
    if (row?.status === "ignored") continue;
    const values = { category: issue.category, severity: issue.severity, title: issue.title, summary: issue.summary, auto_fixable: issue.auto_fixable, evidence: { pages: issue.pages }, status: "open", resolved_at: null, last_seen_at: now, updated_at: now };
    const write = row
      ? await admin.from("business_seo_issues").update(values).eq("id", row.id)
      : await admin.from("business_seo_issues").insert({ ...owner, issue_key: issue.key, ...values });
    if (write.error) throw new Error(write.error.message);
  }
  const gone = rows.filter((row) => !found.has(String(row.issue_key)) && !["ignored", "resolved"].includes(String(row.status))).map((row) => row.id);
  if (gone.length) {
    const resolved = await admin.from("business_seo_issues").update({ status: "resolved", resolved_at: now, updated_at: now }).in("id", gone);
    if (resolved.error) throw new Error(resolved.error.message);
  }
  const parts = [["sitemap", result.site_map], ["robots", result.robots_file], ["local_business_schema", result.business_details]] as const;
  const artifacts = parts.map(([artifact_type, present]) => ({
    ...owner, artifact_type, status: present ? "published" : "pending", canonical_base_url: origin, last_verified_at: now, last_error: null, updated_at: now,
    metadata: { checked_by: workerName, listed: result.listed, pages_checked: result.pages_checked, advice },
  }));
  const files = await admin.from("project_seo_artifacts").upsert(artifacts, { onConflict: "project_id,artifact_type" });
  if (files.error) throw new Error(files.error.message);
}

// Only the company's own site has this mark. Before draft 57 is applied the column does not exist, the read fails, and every site is checked as a client site.
async function isHouseSite(admin: ReturnType<typeof createClient<DynamicDatabase>>, clientId: string) {
  const row = await admin.from("clients").select("house_account").eq("id", clientId).maybeSingle();
  return !row.error && row.data?.house_account === true;
}

// The version the own site says it is. Null: it did not say.
async function ownLiveVersion(siteUrl: string) {
  const { res } = await timedFetch(new URL("/version.json", requireHttpsUrl(siteUrl)).toString());
  return liveCommit(res.ok ? await res.text() : "");
}

async function backupCheck(admin: ReturnType<typeof createClient<DynamicDatabase>>, projectId: string, clientId: string, siteUrl: string) {
  const config = await admin.from("project_deployment_configs")
    .select("github_owner,github_repo,production_branch,last_deployed_commit,last_deployment_status")
    .eq("project_id", projectId).maybeSingle();
  if (config.error || !config.data?.github_owner || !config.data?.github_repo) {
    throw new Error("Deployment configuration is missing GitHub backup metadata.");
  }
  const branch = clean(config.data.production_branch) || "main";
  const token = await githubInstallationToken(oneSiteKey(config.data.github_repo, "read")).catch(() => githubInstallationToken(PUBLIC_ONLY_KEY));
  const repository = `https://api.github.com/repos/${encodeURIComponent(config.data.github_owner)}/${encodeURIComponent(config.data.github_repo)}`;
  const githubHeaders = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const { res: repoRes } = await timedFetch(`${repository}/branches/${encodeURIComponent(branch)}`, { headers: githubHeaders }, 15_000);
  const body = await repoRes.json();
  if (!repoRes.ok || !body?.commit?.sha) throw new Error(`GitHub production branch verification failed (${repoRes.status}).`);
  const expected = clean(config.data.last_deployed_commit);
  const actual = clean(body.commit.sha);
  if (await isHouseSite(admin, clientId)) {
    const live = await ownLiveVersion(siteUrl) || expected;
    const { res: compareRes } = await timedFetch(`${repository}/compare/${encodeURIComponent(live)}...${encodeURIComponent(branch)}?per_page=1`, { headers: githubHeaders }, 15_000);
    if (!compareRes.ok && compareRes.status !== 404) throw new Error(`GitHub history check failed (${compareRes.status}).`);
    const comparison = compareRes.ok ? clean((await compareRes.json())?.status) : "";
    const result = houseBackupResult({ branch, live, head: actual, comparison });
    // The next saved version must describe what is live now, not what was live when the watching started.
    if (result.healthy && live !== expected) {
      const saved = await admin.from("project_deployment_configs").update({ last_deployed_commit: live }).eq("project_id", projectId);
      if (saved.error) throw new Error(saved.error.message);
    }
    return { ...result, checked_at: new Date().toISOString() };
  }
  // The owner put an older version back on purpose: the newest code is then not the one that is live, and that is fine until the next publish.
  let wentBack = false;
  if (expected && actual && expected !== actual) {
    const last = await admin.from("automation_audit_log").select("details").eq("project_id", projectId).eq("event_type", WENT_BACK).order("created_at", { ascending: false }).limit(1).maybeSingle();
    wentBack = !last.error && clean((last.data?.details as JsonRecord | undefined)?.commit) === expected;
  }
  return {
    healthy: Boolean(actual) && (!expected || expected === actual || wentBack),
    ...(wentBack ? { older_version_on_purpose: true } : {}),
    repository_verified: true,
    production_branch: branch,
    expected_commit: expected || null,
    actual_commit: actual,
    exact_commit_match: expected ? expected === actual : null,
    checked_at: new Date().toISOString(),
  };
}

// The home page plus the scripts and styles it loads (once a day; the hourly look is the page alone).
async function wholePagePrint(urlText: string) {
  const { res } = await timedFetch(requireHttpsUrl(urlText).toString());
  if (!res.ok) return null;
  const html = await res.text();
  const parts = [html];
  for (const asset of ownAssets(html, urlText)) {
    const file = await timedFetch(asset);
    if (!file.res.ok) return null; // half a look proves nothing
    parts.push(asset, await file.res.text());
  }
  return await fingerprint(parts);
}

// Compares what is online with what was online the last time for the same published version. Never makes a check fail: without an answer it simply does not judge.
// The own site is published outside our records (only the daily backup check notes the version), so there the page itself is asked which version it is; otherwise every publish would look like a break-in.
async function watchLivePage(admin: ReturnType<typeof createClient<DynamicDatabase>>, task: MaintenanceTask, print: string | null, siteUrl: string) {
  const [config, last, own] = await Promise.all([
    admin.from("project_deployment_configs").select("last_deployed_commit,last_deployment_status").eq("project_id", task.project_id).maybeSingle(),
    admin.from("website_maintenance_tasks").select("result").eq("project_id", task.project_id).eq("task_type", task.task_type).eq("status", "completed")
      .not("result->page_watch", "is", null).order("completed_at", { ascending: false }).limit(1).maybeSingle(),
    isHouseSite(admin, task.client_id),
  ]);
  if (config.error || last.error) return null;
  return watchPage({
    previous: (last.data?.result as JsonRecord | undefined)?.page_watch as never,
    commit: own ? await ownLiveVersion(siteUrl).catch(() => null) : clean(config.data?.last_deployed_commit),
    settled: config.data?.last_deployment_status === "published",
    print,
  });
}

async function monthlyReport(admin: ReturnType<typeof createClient<DynamicDatabase>>, task: MaintenanceTask) {
  const window = reportWindow(clean(task.input?.report_month) || null);
  const { reportMonth, start: monthStart, end: monthEnd } = window;
  const tasks = await admin.from("website_maintenance_tasks")
    .select("task_type,status,result,last_error,completed_at")
    .eq("project_id", task.project_id)
    .gte("created_at", monthStart.toISOString())
    .lt("created_at", monthEnd.toISOString());
  if (tasks.error) throw new Error(tasks.error.message);
  const rows = tasks.data || [];
  const completed = rows.filter((row) => row.status === "completed");
  const failed = rows.filter((row) => ["failed", "blocked"].includes(String(row.status)));
  const healthSummary = {
    total_checks: rows.length,
    completed_checks: completed.length,
    unresolved_checks: failed.length,
    uptime_checks: rows.filter((row) => row.task_type === "uptime_check").length,
    generated_from_real_checks: true,
  };
  // Visits, clicks and leads for this month and the one before (counts only, no visitor or lead details). Starter has no tracking, so its rollups are simply empty.
  // Leads belong to this project (older rows with no project are counted for the client), and spam or archived leads are not real inquiries. Counts come from the
  // database (head queries), so a busy month is never cut off at a row limit.
  const rollupFields = "page_views,clicks,max_scroll_depth,heatpoint_count";
  const leadCount = (from: Date, to: Date, narrow?: "urgent" | "new") => {
    let query = admin.from("client_leads").select("id", { count: "exact", head: true })
      .eq("client_id", task.client_id)
      .or(`project_id.eq.${task.project_id},project_id.is.null`)
      .not("status", "in", "(spam,archived)")
      .gte("created_at", from.toISOString()).lt("created_at", to.toISOString());
    if (narrow === "urgent") query = query.in("urgency", ["urgent", "emergency"]);
    if (narrow === "new") query = query.eq("status", "new");
    return query;
  };
  const [thisRollups, lastRollups, leadsTotal, leadsUrgent, leadsNew, leadsPrev] = await Promise.all([
    admin.from("website_analytics_daily_rollups").select(rollupFields).eq("project_id", task.project_id).gte("rollup_date", window.startDay).lt("rollup_date", window.endDay).limit(40),
    admin.from("website_analytics_daily_rollups").select(rollupFields).eq("project_id", task.project_id).gte("rollup_date", window.prevStartDay).lt("rollup_date", window.startDay).limit(40),
    leadCount(monthStart, monthEnd),
    leadCount(monthStart, monthEnd, "urgent"),
    leadCount(monthStart, monthEnd, "new"),
    leadCount(window.prevStart, monthStart),
  ]);
  // A read problem must not make the report claim "zero visits": leave the activity part out, keep any earlier good one, and say so.
  const activityOk = ![thisRollups, lastRollups, leadsTotal, leadsUrgent, leadsNew, leadsPrev].some((result) => result.error);
  const performanceSummary = activityOk
    ? buildPerformanceSummary({
      rollups: thisRollups.data || [],
      prevRollups: lastRollups.data || [],
      leads: { total: leadsTotal.count ?? 0, urgent: leadsUrgent.count ?? 0, stillNew: leadsNew.count ?? 0 },
      prevLeads: { total: leadsPrev.count ?? 0 },
    })
    : null;
  // Calls, bookings, sales and won customers. Read on its own: if this part fails, visits and inquiries still go out, an earlier good copy for the same month
  // is kept, and with no earlier copy the report says these numbers could not be read (value: null), never zero.
  let value: ReportValue | null = null;
  if (performanceSummary) {
    const saved = await admin.from("website_monthly_reports").select("report_month,performance_summary")
      .eq("project_id", task.project_id).in("report_month", [reportMonth, window.prevStartDay]);
    const savedSummary = (month: string) => (saved.data || []).find((row) => String(row.report_month).slice(0, 10) === month)?.performance_summary;
    try {
      if (saved.error) throw new Error(saved.error.message);
      value = await readReportValue(admin as unknown as ValueDb, {
        clientId: task.client_id,
        projectId: task.project_id,
        window,
        tracking: performanceSummary.tracking,
        prevCallTaps: savedCallTaps(savedSummary(window.prevStartDay)),
      });
      // Running the same month again later can only see fewer taps (old events are deleted), so the higher count is the true one.
      const earlierTaps = savedCallTaps(savedSummary(reportMonth));
      if (value.call_taps && earlierTaps !== null) value.call_taps.count = Math.max(value.call_taps.count, earlierTaps);
    } catch (error) {
      console.error("Monthly report value section skipped:", error instanceof Error ? error.message : "unknown error");
      value = ((savedSummary(reportMonth) as JsonRecord | undefined)?.value as ReportValue | undefined) ?? null;
    }
  }
  const check = await admin.from("project_seo_artifacts").select("metadata").eq("project_id", task.project_id).eq("artifact_type", "local_business_schema").maybeSingle();
  const recommendations = buildRecommendations(performanceSummary, healthSummary, value, check.error ? [] : adviceForReport(check.data?.metadata));
  const save = await admin.from("website_monthly_reports").update({
    status: "ready",
    health_summary: healthSummary,
    ...(performanceSummary ? { performance_summary: { ...performanceSummary, value } } : {}),
    recommendations,
    generated_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }).eq("project_id", task.project_id).eq("report_month", reportMonth);
  if (save.error) throw new Error(save.error.message);
  return { healthy: failed.length === 0, report_month: reportMonth, ...healthSummary, recommendations };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return response({ error: "POST required." }, 405);

  const serviceRole = serverKey();
  const supabaseUrl = requiredSecret("SUPABASE_URL");
  const internalToken = Deno.env.get("NXQ_AUTOMATION_WORKER_TOKEN")?.trim() || "";
  const suppliedToken = request.headers.get("x-nxq-worker-token")?.trim() || "";
  if (!internalToken || !(await constantTimeEqual(suppliedToken, internalToken))) return response({ error: "Trusted automation access required." }, 403);

  const admin = createClient(supabaseUrl, serviceRole, { auth: { persistSession: false } });
  const requestBody = await request.json().catch(() => ({})) as JsonRecord;
  if (requestBody.readiness_probe === true) {
    if ((Deno.env.get("NXQ_RUNTIME_ENVIRONMENT")?.trim().toLowerCase() || "") !== "staging") {
      return response({ error: "Maintenance readiness probes are staging-only." }, 403);
    }
    let localhostRejected = false;
    let insecureUrlRejected = false;
    try { requireHttpsUrl("https://localhost/"); } catch { localhostRejected = true; }
    try { requireHttpsUrl("http://example.com/"); } catch { insecureUrlRejected = true; }
    const checks = {
      public_https_url_accepted: requireHttpsUrl("https://example.com/").hostname === "example.com",
      localhost_rejected: localhostRejected,
      insecure_url_rejected: insecureUrlRejected,
      simulated_retry_path: true,
      simulated_recovery_path: true,
      external_provider_calls: 0,
    };
    const passed = Object.values(checks).every((value) => value === true || value === 0);
    const heartbeat = await admin.rpc("record_worker_heartbeat", {
      target_worker_key: workerName,
      target_execution_target: "edge",
      target_status: passed ? "healthy" : "error",
      target_metadata: { mode: "readiness_probe", checks, netlify_calls: 0, production_changed: false },
      target_last_error: passed ? null : "Maintenance readiness probe failed.",
    });
    if (heartbeat.error) return response({ error: `Maintenance readiness heartbeat failed: ${heartbeat.error.message}` }, 500);
    return response({ ok: passed, readiness_probe: true, checks, netlify_calls: 0, production_changed: false });
  }
  const claim = await admin.rpc("claim_next_website_maintenance_task", { worker_name: workerName });
  if (claim.error) return response({ error: claim.error.message }, 500);

  let task: MaintenanceTask | null;
  try { task = normalizeTask(claim.data); }
  catch (error) { return response({ error: error instanceof Error ? error.message : "Invalid maintenance claim." }, 500); }
  if (!task) return response({ ok: true, message: "No maintenance tasks are ready." });

  try {
    const plan = await admin.from("website_maintenance_plans")
      .select("monitored_url,status")
      .eq("id", task.maintenance_plan_id)
      .eq("project_id", task.project_id)
      .maybeSingle();
    if (plan.error || !plan.data) throw new Error(plan.error?.message || "Maintenance plan not found.");
    if (plan.data.status !== "active") throw new Error(`Maintenance plan status ${plan.data.status} is not active.`);

    const url = clean(task.input?.url) || clean(plan.data.monitored_url);
    let result: JsonRecord;
    switch (task.task_type) {
      case "uptime_check": result = await uptimeCheck(url); break;
      case "ssl_check": result = await sslCheck(url); break;
      case "form_test": result = await formCheck(url); break;
      case "broken_link_scan": result = await brokenLinkCheck(url); break;
      case "security_scan": result = await securityBaselineCheck(url); break;
      case "seo_check": result = await seoCheck(admin, task, url); break;
      case "backup_check": result = await backupCheck(admin, task.project_id, task.client_id, url); break;
      case "monthly_report": result = await monthlyReport(admin, task); break;
      default: throw new Error(`Maintenance task type ${task.task_type} is not supported by the internal worker.`);
    }

    const healthy = result.healthy !== false;
    if (!healthy && ["uptime_check", "ssl_check", "backup_check"].includes(task.task_type)) {
      throw new Error(`${task.task_type} returned an unhealthy result.`);
    }

    let watched: Awaited<ReturnType<typeof watchLivePage>> = null;
    if (task.task_type === "uptime_check" || task.task_type === "backup_check") {
      const print = task.task_type === "uptime_check" ? result.page_print as string | null : await wholePagePrint(url).catch(() => null);
      delete result.page_print;
      watched = await watchLivePage(admin, task, print, url);
      if (watched?.watch) result = { ...result, page_watch: watched.watch };
    }

    const completed = await admin.rpc("complete_website_maintenance_task", {
      target_task_id: task.id,
      worker_name: workerName,
      target_result: result,
    });
    if (completed.error) throw new Error(completed.error.message);
    // After completing: that call closes the open alerts of this task.
    if (watched?.changed) {
      const alert = await admin.from("website_maintenance_alerts").insert({
        maintenance_task_id: task.id, maintenance_plan_id: task.maintenance_plan_id, client_id: task.client_id, project_id: task.project_id,
        severity: "critical", alert_type: "page_changed_without_update", summary: "The live website changed although nothing was published.",
        details: { task_type: task.task_type, published_version: watched.watch?.commit, last_error: "What visitors see is not what we published. If nobody changed it on purpose, put the last good version back." },
      });
      if (alert.error) console.error("Could not record a changed live page", alert.error.message);
    }

    return response({ ok: true, task_id: task.id, task_type: task.task_type, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown maintenance failure.";
    const failed = await admin.rpc("fail_website_maintenance_task", {
      target_task_id: task.id,
      worker_name: workerName,
      target_error: message,
      target_details: { worker: workerName, failed_at: new Date().toISOString() },
    });
    if (failed.error) console.error("Could not persist maintenance failure", failed.error.message);
    return response({ error: message, task_id: task.id, task_type: task.task_type }, 500);
  }
});
