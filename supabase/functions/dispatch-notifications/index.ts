import { createClient } from "../_shared/database-client.ts";
import { requirePublicHttpsUrl } from "../_shared/outbound-security.ts";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import type { DynamicDatabase } from "../_shared/dynamic-database.ts";
import { emailNotificationsEnabled, ensureEmailCopies, resolveRecipientEmail } from "../_shared/notification-email.ts";
import type { ClientContact, EmailDeliveryInsert, EmailStore } from "../_shared/notification-email.ts";
import { serverKey } from "../_shared/database-keys.ts";

type Delivery = {
  id: string;
  client_id: string | null;
  project_id: string | null;
  channel: string;
  recipient_kind: string;
  recipient_reference: string | null;
  template_key: string;
  subject: string | null;
  body: string;
  priority: string;
  status: string;
  provider_key: string | null;
  attempts: number;
  max_attempts: number;
  metadata: Record<string, unknown> | null;
};

type AdapterResponse = Record<string, unknown>;
type DeliveryDecision={decision?:string;reason?:string;next_run_after?:string};
type ProviderUpdateResult={error:{message:string}|null};
type ProviderUpdateFilter={eq:(column:string,value:unknown)=>ProviderUpdateFilter;is:(column:string,value:unknown)=>PromiseLike<ProviderUpdateResult>};
type ProviderUpdateClient={from:(table:string)=>{update:(values:Record<string,unknown>)=>ProviderUpdateFilter}};
const headers = { "Content-Type": "application/json" };
const workerName = "dispatch-notifications";

function secret(name: string) { const value = Deno.env.get(name)?.trim(); if (!value) throw new Error(`Missing protected secret: ${name}`); return value; }
function response(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers }); }
function asAdapterResponse(value: unknown): AdapterResponse { if (!value || typeof value !== "object" || Array.isArray(value)) return {}; return value as AdapterResponse; }
function asDecision(value:unknown):DeliveryDecision{if(!value||typeof value!=="object"||Array.isArray(value))return {};return value as DeliveryDecision;}

async function recordNotificationProviderHealth(
  admin: unknown,
  status: "healthy" | "error",
  error: string | null,
) {
  const now = new Date().toISOString();
  const client = admin as ProviderUpdateClient;
  const update = await client.from("nxq_provider_connections").update({
    status,
    last_checked_at: now,
    last_success_at: status === "healthy" ? now : undefined,
    last_error: status === "healthy" ? null : error?.slice(0, 500) || "Notification provider call failed.",
    updated_at: now,
  }).eq("provider_key", "notification_adapter").eq("scope_type", "global").is("scope_id", null);
  if (update.error) console.error("Failed to persist notification provider health", update.error.message);
}

async function postAdapter(delivery: Delivery) {
  const endpoint = Deno.env.get("NXQ_NOTIFICATION_ADAPTER_URL")?.trim();
  const token = Deno.env.get("NXQ_NOTIFICATION_ADAPTER_TOKEN")?.trim();
  if (!endpoint || !token) throw new Error("Notification provider adapter is not configured.");
  const safeEndpoint = requirePublicHttpsUrl(endpoint, "Notification adapter URL");
  const idempotencyKey = delivery.id;
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(safeEndpoint.toString(), {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-NXQ-Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({
        idempotency_key: idempotencyKey,
        channel: delivery.channel,
        provider_key: delivery.provider_key,
        recipient_kind: delivery.recipient_kind,
        recipient_reference: delivery.recipient_reference,
        template_key: delivery.template_key,
        subject: delivery.subject,
        body: delivery.body,
        metadata: delivery.metadata || {},
      }),
      signal: controller.signal,
    });
    const text = await res.text(); let body: AdapterResponse = {};
    try { body = text ? asAdapterResponse(JSON.parse(text) as unknown) : {}; } catch { body = { message: text }; }
    if (!res.ok) throw new Error(`Notification adapter failed (${res.status}): ${String(body.message || body.error || "unknown").slice(0, 300)}`);
    const echoedKey = String(body.idempotency_key || "");
    if (echoedKey !== idempotencyKey) throw new Error("Notification adapter did not confirm the Terium idempotency key.");
    const providerMessageId = String(body.provider_message_id || body.id || "");
    if (!providerMessageId) throw new Error("Notification adapter success response did not include a provider message id.");
    return { provider_message_id: providerMessageId, provider_status: String(body.status || "delivered"), idempotency_key: echoedKey };
  } finally { clearTimeout(timeout); }
}

// Database access for the email recipient logic (kept here so the shared module stays pure and testable).
function makeEmailStore(admin: ReturnType<typeof createClient<DynamicDatabase>>): EmailStore {
  return {
    async getClient(clientId: string): Promise<ClientContact | null> {
      const res = await admin.from("clients").select("contact_email,qa_only,status").eq("id", clientId).maybeSingle();
      if (res.error) throw new Error(`Client contact lookup failed: ${res.error.message}`);
      return (res.data as ClientContact | null) ?? null;
    },
    async listOwnerEmails(): Promise<string[]> {
      const owners = await admin.from("owner_users").select("auth_user_id").limit(10);
      if (owners.error) throw new Error(`Owner lookup failed: ${owners.error.message}`);
      const emails: string[] = [];
      for (const row of (owners.data || []) as { auth_user_id: string | null }[]) {
        if (!row.auth_user_id) continue;
        const user = await admin.auth.admin.getUserById(row.auth_user_id);
        const email = user.data?.user?.email;
        if (email) emails.push(email);
      }
      return emails;
    },
    async hasEmailCopy(sourceDeliveryId: string, recipient: string): Promise<boolean> {
      const res = await admin.from("notification_deliveries").select("id").eq("channel", "email").eq("recipient_reference", recipient).contains("metadata", { email_of_delivery_id: sourceDeliveryId }).limit(1);
      if (res.error) throw new Error(`Email copy lookup failed: ${res.error.message}`);
      return (res.data || []).length > 0;
    },
    async getBookingContact(requestId: string, clientId: string) {
      const res = await admin.from("booking_appointment_requests").select("contact_email,requested_start_at").eq("id", requestId).eq("client_id", clientId).maybeSingle();
      if (res.error) throw new Error(`Booking contact lookup failed: ${res.error.message}`);
      return (res.data as { contact_email: string | null; requested_start_at: string } | null) ?? null;
    },
    async insertEmailDelivery(row: EmailDeliveryInsert): Promise<void> {
      const res = await admin.from("notification_deliveries").insert(row);
      if (res.error) throw new Error(`Email copy insert failed: ${res.error.message}`);
    },
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ ok: false, error: "Method not allowed." }, 405);
  if (!(await constantTimeEqual(req.headers.get("x-nxq-worker-token") || "", secret("NXQ_AUTOMATION_WORKER_TOKEN")))) return response({ ok: false, error: "Unauthorized." }, 401);
  const admin = createClient(secret("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
  const adapterConfigured = Boolean(Deno.env.get("NXQ_NOTIFICATION_ADAPTER_URL")?.trim() && Deno.env.get("NXQ_NOTIFICATION_ADAPTER_TOKEN")?.trim());
  const deliveryMode = adapterConfigured ? "external_and_in_app" : "in_app_only";
  // Off unless the owner sets NXQ_EMAIL_NOTIFICATIONS_ENABLED=true AND the provider adapter is configured.
  const emailCopiesEnabled = adapterConfigured && emailNotificationsEnabled(Deno.env.get("NXQ_EMAIL_NOTIFICATIONS_ENABLED"));
  const emailStore = makeEmailStore(admin);
  try {
    const heartbeat = await admin.rpc("record_worker_heartbeat", {
      target_worker_key: workerName,
      target_execution_target: "provider",
      target_status: adapterConfigured ? "healthy" : "degraded",
      target_metadata: { adapter_configured: adapterConfigured, delivery_mode: deliveryMode, external_delivery_enabled: adapterConfigured, email_on: emailCopiesEnabled, checked_at: new Date().toISOString() },
      target_last_error: adapterConfigured ? null : "Notification adapter is not configured.",
    });
    if (heartbeat.error) throw new Error(`Notification heartbeat failed: ${heartbeat.error.message}`);
    const due = await admin.from("notification_deliveries").select("*").in("status", ["queued", "failed"]).lte("run_after", new Date().toISOString()).order("priority", { ascending: false }).order("created_at", { ascending: true }).limit(25);
    if (due.error) throw new Error(`Notification queue read failed: ${due.error.message}`);
    let delivered = 0, failed = 0, blocked = 0, deferred = 0, digestPending = 0;

    for (const raw of due.data || []) {
      const delivery = raw as Delivery;
      const policy=await admin.rpc("notification_delivery_decision",{target_delivery_id:delivery.id});
      if(policy.error)throw new Error(`Notification policy failed: ${policy.error.message}`);
      const decision=asDecision(policy.data);
      if(decision.decision==="digest"){digestPending++;continue;}
      if(decision.decision==="defer"){
        const next=typeof decision.next_run_after==="string"?decision.next_run_after:new Date(Date.now()+3600000).toISOString();
        const deferredWrite=await admin.from("notification_deliveries").update({run_after:next,last_error:null,updated_at:new Date().toISOString()}).eq("id",delivery.id).in("status",["queued","failed"]);
        if(deferredWrite.error)throw new Error(`Notification defer persistence failed: ${deferredWrite.error.message}`);
        deferred++;continue;
      }
      if(decision.decision==="blocked"){
        const blockedWrite=await admin.from("notification_deliveries").update({status:"blocked",last_error:`Delivery blocked by notification preference: ${String(decision.reason||"policy")}`,updated_at:new Date().toISOString()}).eq("id",delivery.id).in("status",["queued","failed"]);
        if(blockedWrite.error)throw new Error(`Notification block persistence failed: ${blockedWrite.error.message}`);
        blocked++;continue;
      }
      if(decision.decision!=="immediate")throw new Error(`Unsupported notification policy decision: ${String(decision.decision||"missing")}`);

      const claim = await admin.from("notification_deliveries").update({ status: "sending", attempts: Number(delivery.attempts || 0) + 1, updated_at: new Date().toISOString() }).eq("id", delivery.id).in("status", ["queued", "failed"]).select("*").maybeSingle();
      if (claim.error && /capability denied|usage limit/i.test(claim.error.message)) {
        // The database's paid-capability guard refused the send (e.g. client not approved with active billing). Record it so the row stops being retried silently.
        const refused = await admin.from("notification_deliveries").update({ status: "blocked", last_error: `Send refused by billing guard: ${claim.error.message}`.slice(0, 2000), updated_at: new Date().toISOString() }).eq("id", delivery.id).in("status", ["queued", "failed"]);
        if (refused.error) throw new Error(`Notification guard-block persistence failed: ${refused.error.message}`);
        blocked++; continue;
      }
      if (claim.error || !claim.data) continue;
      const current = claim.data as Delivery;
      let providerAccepted = false;
      let acceptedProviderMessageId = "";
      let providerCallAttempted = false;
      try {
        if (current.channel === "in_app") {
          if (emailCopiesEnabled) {
            // Email copy first (idempotent), so a crash here is retried instead of losing the email; a failure never blocks the in-app notice.
            try { await ensureEmailCopies(emailStore, current, true); }
            catch (copyError) { console.error("Email copy creation failed", copyError instanceof Error ? copyError.message : "unknown"); }
          }
          const done = await admin.from("notification_deliveries").update({ status: "delivered", delivered_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() }).eq("id", current.id).eq("status","sending");
          if (done.error) throw new Error(done.error.message); delivered++; continue;
        }
        const endpointReady = Boolean(Deno.env.get("NXQ_NOTIFICATION_ADAPTER_URL")?.trim() && Deno.env.get("NXQ_NOTIFICATION_ADAPTER_TOKEN")?.trim());
        if (!endpointReady) {
          const blockedWrite=await admin.from("notification_deliveries").update({ status: "blocked", last_error: "External notification delivery is disabled until a provider adapter is configured. In-app notifications remain available.", updated_at: new Date().toISOString(), metadata: { ...(current.metadata || {}), delivery_mode: "in_app_only", external_delivery_enabled: false } }).eq("id", current.id).eq("status","sending");
          if(blockedWrite.error)throw new Error(`Notification adapter-block persistence failed: ${blockedWrite.error.message}`);
          blocked++; continue;
        }
        if (!emailCopiesEnabled) {
          const off = await admin.from("notification_deliveries").update({ status: "blocked", last_error: "Email notifications are switched off (NXQ_EMAIL_NOTIFICATIONS_ENABLED is not true). In-app notifications are unaffected.", updated_at: new Date().toISOString() }).eq("id", current.id).eq("status", "sending");
          if (off.error) throw new Error(`Notification email-off persistence failed: ${off.error.message}`);
          blocked++; continue;
        }
        const recipient = await resolveRecipientEmail(emailStore, current);
        if (!recipient.email) {
          const noAddress = await admin.from("notification_deliveries").update({ status: "blocked", last_error: `No deliverable recipient email address (${recipient.reason}).`, updated_at: new Date().toISOString() }).eq("id", current.id).eq("status", "sending");
          if (noAddress.error) throw new Error(`Notification recipient-block persistence failed: ${noAddress.error.message}`);
          blocked++; continue;
        }
        providerCallAttempted = true;
        const result = await postAdapter({ ...current, recipient_reference: recipient.email });
        providerAccepted = true;
        acceptedProviderMessageId = result.provider_message_id;
        const deliveredWrite=await admin.from("notification_deliveries").update({
          status: "delivered",
          provider_message_id: result.provider_message_id,
          delivered_at: new Date().toISOString(),
          last_error: null,
          updated_at: new Date().toISOString(),
          metadata: { ...(current.metadata || {}), provider_status: result.provider_status, provider_idempotency_key: result.idempotency_key },
        }).eq("id", current.id).eq("status","sending");
        if(deliveredWrite.error)throw new Error(`Notification delivered-state persistence failed after provider acceptance: ${deliveredWrite.error.message}`);
        await recordNotificationProviderHealth(admin, "healthy", null);
        delivered++;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown notification failure";
        if(providerAccepted){
          const ambiguousWrite=await admin.from("notification_deliveries").update({
            status:"blocked",
            provider_message_id:acceptedProviderMessageId || null,
            last_error:`Provider accepted this delivery, but Terium could not safely finalize local state. Automatic resend is blocked to prevent duplicates. ${message}`.slice(0,2000),
            updated_at:new Date().toISOString(),
            metadata:{...(current.metadata||{}),provider_acceptance_ambiguous:true,provider_idempotency_key:current.id},
          }).eq("id",current.id).eq("status","sending");
          if(current.client_id){
            await admin.from("automation_escalations").insert({client_id:current.client_id,project_id:current.project_id,escalation_type:"notification_delivery_ambiguous",severity:"warning",title:"Notification delivery needs reconciliation",summary:`A ${current.channel} provider accepted a notification but Terium could not safely finalize delivery state. Automatic resend was blocked.`,details:{notification_delivery_id:current.id,provider_message_id:acceptedProviderMessageId||null,idempotency_key:current.id,error:message,local_block_write_failed:Boolean(ambiguousWrite.error)}});
          }
          blocked++; continue;
        }
        if(providerCallAttempted) await recordNotificationProviderHealth(admin, "error", message);
        const exhausted = current.attempts >= current.max_attempts;
        const failedWrite=await admin.from("notification_deliveries").update({ status: exhausted ? "blocked" : "failed", last_error: message.slice(0, 2000), run_after: exhausted ? current.metadata?.run_after : new Date(Date.now() + Math.min(3600000, Math.max(120000, 2 ** Math.min(current.attempts, 5) * 60000))).toISOString(), updated_at: new Date().toISOString() }).eq("id", current.id).eq("status","sending");
        if(failedWrite.error)throw new Error(`Notification failure persistence failed: ${failedWrite.error.message}`, { cause: error });
        if (exhausted && current.client_id) await admin.from("automation_escalations").insert({ client_id: current.client_id, project_id: current.project_id, escalation_type: "notification_delivery_exhausted", severity: "warning", title: "Notification delivery needs attention", summary: `A ${current.channel} notification exhausted automatic retries.`, details: { notification_delivery_id: current.id, channel: current.channel, error: message } });
        failed++;
      }
    }
    await admin.rpc("record_worker_heartbeat", {
      target_worker_key: workerName,
      target_execution_target: "provider",
      target_status: adapterConfigured ? "healthy" : "degraded",
      target_metadata: { adapter_configured: adapterConfigured, delivery_mode: deliveryMode, external_delivery_enabled: adapterConfigured, email_on: emailCopiesEnabled, delivered, failed, blocked, deferred, digest_pending: digestPending },
      target_last_error: adapterConfigured ? null : "Notification adapter is not configured.",
    });
    return response({ ok: true, mode: deliveryMode, external_delivery_enabled: adapterConfigured, processed: (due.data || []).length, delivered, failed, blocked, deferred, digest_pending: digestPending });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Notification dispatcher failed.";
    await admin.rpc("record_worker_heartbeat", { target_worker_key: workerName, target_execution_target: "provider", target_status: "error", target_metadata: { adapter_configured: adapterConfigured }, target_last_error: message });
    return response({ ok: false, error: message }, 500);
  }
});
