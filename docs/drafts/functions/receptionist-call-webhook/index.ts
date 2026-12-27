// receptionist-call-webhook: receives call events from the voice provider and runs the Terium receptionist rules (core.ts). Also runs the stuck-call sweep (worker token).
// Switched OFF by default: it answers 503 unless NXQ_RECEPTIONIST_ENABLED is "true". Nothing is parsed or trusted before the provider's signature is verified.
// Draft, NOT in supabase/functions yet: see README.md in this folder ("Adopting"), every step is gated.
import { createClient } from "npm:@supabase/supabase-js@2";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { handleCallCost, handleCallEnded, handleCallStarted, sweepStuckCalls, type Alert, type EndDeps, type StartDeps } from "./core.ts";
import { buildBusinessKnowledge, type KnowledgeBooking } from "./knowledge.ts";
import { pickProvider } from "./pick.ts";
import { preparePhone, savedSetup } from "./prepare.ts";
import { zoneWorks } from "./setup.ts";

const headers = { "Content-Type": "application/json" };
const MAX_BODY_BYTES = 65_536;
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const on = (name: string) => Deno.env.get(name)?.trim().toLowerCase() === "true";
function secret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

// Reads the body with a hard stop, so an oversized request is refused without being held in memory.
async function readLimited(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) return null;
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BODY_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { all.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder().decode(all);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: portalHeaders() });
  if (req.method !== "POST") return respond({ ok: false, error: "Method not allowed." }, 405);
  // The owner's setup button (prepare below): also while the receptionist is off, because nothing it creates can answer a call by itself.
  if (req.headers.get("x-terium-action") === "prepare") return await prepare(req);
  if (!on("NXQ_RECEPTIONIST_ENABLED")) return respond({ ok: false, error: "The receptionist is switched off." }, 503);
  try {
    const admin = createClient(secret("SUPABASE_URL"), secret("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const providerKey = Deno.env.get("NXQ_RECEPTIONIST_PROVIDER")?.trim() || "";
    let provider = pickProvider(providerKey, { assistantId: "", toolUrl: callsUrl() });
    if (!provider) return respond({ ok: false, error: "The receptionist is not configured." }, 503);

    // Owner alerts: one open item per (type, call). No phone numbers or caller words ever go into an alert.
    const raise = async (alerts: Alert[]) => {
      for (const alert of alerts) {
        try {
          await admin.from("automation_escalations").insert({
            escalation_type: `receptionist_${alert.type}`, severity: alert.type === "cost_overrun" || alert.type === "call_ended_unknown" ? "high" : "medium",
            title: "Receptionist call needs a look", summary: `Receptionist event: ${alert.type.replace(/_/g, " ")}. Check the call in the owner portal and the provider's usage page.`, details: { call_id: alert.callId, ...alert.detail },
          });
        } catch { /* the call record already holds the facts; an alert failure never fails the webhook */ }
      }
    };

    // ----- the stuck-call sweep (scheduler, worker token) -----
    const workerToken = req.headers.get("x-nxq-worker-token");
    if (workerToken !== null) {
      if (!(await constantTimeEqual(workerToken, secret("NXQ_AUTOMATION_WORKER_TOKEN")))) return respond({ ok: false, error: "Unauthorized." }, 401);
      const swept = await sweepStuckCalls({
        expireStuck: async (minutes) => {
          const result = await admin.rpc("nxq_receptionist_expire_stuck", { older_than_minutes: minutes });
          if (result.error) throw new Error("sweep failed");
          return ((result.data as { call_ids?: string[] } | null)?.call_ids || []).map(String);
        },
      });
      await raise(swept.alerts);
      return respond({ ok: true, expired: swept.count });
    }

    // ----- a call event from the provider: verify BEFORE parsing -----
    const raw = await readLimited(req);
    if (raw === null) return respond({ ok: false, error: "Request too large." }, 413);
    const lower: Record<string, string> = {};
    req.headers.forEach((value, key) => { lower[key.toLowerCase()] = value; });
    if (!(await provider.verify(raw, lower, secret("NXQ_RECEPTIONIST_WEBHOOK_SECRET"), Math.floor(Date.now() / 1000)))) return respond({ ok: false, error: "Invalid signature." }, 401);
    // A tool the assistant used (it only needs a short answer), then orders that need no database: speak, hang up, stop a conversation that goes in circles.
    const reply = provider.toolReply?.(raw);
    if (reply) return respond(reply);
    const steps = provider.during?.(raw) ?? [];
    if (steps.length) await provider.send?.(steps, secret("NXQ_RECEPTIONIST_PROVIDER_KEY"));
    const event = provider.parse(raw);
    if (!event) return respond({ ok: true, ignored: true }, 202);

    if (event.type === "call_started") {
      const setup = await admin.from("receptionist_global_settings").select("phone_setup").eq("singleton", true).maybeSingle();
      provider = pickProvider(providerKey, { assistantId: savedSetup(setup.data?.phone_setup)?.assistantId ?? "", toolUrl: callsUrl() }) ?? provider;
      const perMinuteRaw = Deno.env.get("NXQ_RECEPTIONIST_ESTIMATED_CENTS_PER_MINUTE")?.trim();
      const deps: StartDeps = {
        async startCall({ dialed, caller, providerKey: key, providerCallId }) {
          const result = await admin.rpc("nxq_receptionist_start_call", { target_dialed_number: dialed, target_caller_number: caller, target_provider_key: key, target_provider_call_id: providerCallId });
          if (result.error) throw new Error("start failed");
          return result.data;
        },
        async noteSpam({ dialed, caller, providerKey: key, providerCallId }) {
          const result = await admin.rpc("nxq_receptionist_note_spam", { target_dialed_number: dialed, target_caller_number: caller, target_provider_key: key, target_provider_call_id: providerCallId });
          if (result.error) throw new Error("spam note failed");
          return { refuse: (result.data as { refuse?: boolean } | null)?.refuse !== false };
        },
        async blockCall(callId, reason) { await admin.rpc("nxq_receptionist_block_call", { target_call_id: callId, target_reason: reason }); },
        async reserveCost({ key, estimateCents }) {
          // The platform cap raises an error when the monthly limit is reached or the emergency stop is on; any error means "no".
          const result = await admin.rpc("nxq_reserve_platform_usage", { target_operation_key: "receptionist_call", target_estimated_cost_cents: estimateCents, target_idempotency_key: key, target_metadata: { feature: "receptionist" } });
          return { allowed: !result.error && (result.data as { allowed?: boolean } | null)?.allowed === true };
        },
        async loadFacts(clientId) {
          // The same facts the website shows, plus the business's own answers (knowledge.ts). Every read fails soft: a missing piece is left out, never guessed.
          const [project, entries, workspace] = await Promise.all([
            admin.from("projects").select("build_plan").eq("client_id", clientId).neq("website_status", "cancelled").order("created_at", { ascending: false }).limit(1).maybeSingle(),
            admin.from("client_assistant_entries").select("question,answer").eq("client_id", clientId).eq("enabled", true).order("sort_order", { ascending: true }).limit(50),
            admin.from("booking_workspaces").select("id,timezone,minimum_lead_minutes,maximum_advance_days,cancellation_policy").eq("client_id", clientId).eq("public_enabled", true).eq("status", "ready").maybeSingle(),
          ]);
          let booking: KnowledgeBooking | null = null;
          if (!workspace.error && workspace.data) {
            const w = workspace.data as { id: string; timezone: string; minimum_lead_minutes: number; maximum_advance_days: number; cancellation_policy: string | null };
            // Appointments are only mentioned when the public page would accept a request right now (account in good standing and, with migration 312, Booking among the client's products).
            const [ok, services, hours] = await Promise.all([
              admin.rpc("nxq_booking_client_ok", { client_uuid: clientId }),
              admin.from("booking_service_definitions").select("name,duration_minutes,active").eq("workspace_id", w.id).limit(40),
              admin.from("booking_availability_rules").select("weekday,start_local,end_local").eq("workspace_id", w.id).limit(60),
            ]);
            if (!ok.error && ok.data === true && !services.error && !hours.error) {
              booking = {
                open: true, timezone: w.timezone, minimumLeadMinutes: w.minimum_lead_minutes, maximumAdvanceDays: w.maximum_advance_days, cancellationPolicy: w.cancellation_policy || "",
                services: (services.data || []).map((s: { name: string; duration_minutes: number; active: boolean }) => ({ name: s.name, durationMinutes: s.duration_minutes, active: s.active === true })),
                hours: (hours.data || []).map((h: { weekday: number; start_local: string; end_local: string }) => ({ weekday: h.weekday, start: String(h.start_local).slice(0, 5), end: String(h.end_local).slice(0, 5) })),
              };
            }
          }
          return buildBusinessKnowledge({ buildPlan: project.error ? null : project.data?.build_plan, answers: entries.error ? [] : entries.data || [], booking });
        },
      };
      const instruction = await handleCallStarted(event, deps, { enabled: true, providerKey, estimatedCentsPerMinute: perMinuteRaw ? Number(perMinuteRaw) : null });
      if (!provider.begin || !provider.send) return respond({ ok: true, instruction });
      // The phone company gets orders, not our reasoning: its answer holds no facts and no numbers.
      await provider.send(provider.begin(instruction, raw), secret("NXQ_RECEPTIONIST_PROVIDER_KEY"));
      return respond({ ok: true });
    }

    const deps: EndDeps = {
      async findCall(key, providerCallId) {
        const row = await admin.from("receptionist_calls").select("id,status,client_id").eq("provider_key", key).eq("provider_call_id", providerCallId).maybeSingle();
        if (row.error || !row.data) return null;
        const settings = await admin.from("receptionist_settings").select("urgent_keywords,time_zone").eq("client_id", row.data.client_id).maybeSingle();
        return { id: String(row.data.id), status: String(row.data.status), urgentKeywords: (settings.data?.urgent_keywords as string[] | undefined) || [], timeZone: zoneWorks(settings.data?.time_zone) ? settings.data.time_zone : null };
      },
      async finishCall(input) {
        const result = await admin.rpc("nxq_receptionist_finish_call", {
          target_call_id: input.callId, target_duration_seconds: input.durationSeconds, target_outcome: input.outcome, target_summary: input.summary, target_caller_name: input.callerName,
          target_caller_number: input.callerNumber, target_reason: input.reason, target_urgency: input.urgency, target_requested_start: input.requestedStart, target_cost_cents: input.costCents,
        });
        if (result.error) throw new Error("finish failed");
        const d = (result.data || {}) as Record<string, unknown>;
        return { ok: d.ok === true, reason: typeof d.reason === "string" ? d.reason : undefined, already_applied: d.already_applied === true, billed_minutes: Number(d.billed_minutes ?? 0), lead_id: (d.lead_id as string | null) ?? null, booking_request_id: (d.booking_request_id as string | null) ?? null, outcome: typeof d.outcome === "string" ? d.outcome : undefined };
      },
      async reservedCents(key) {
        const row = await admin.from("nxq_platform_cost_reservations").select("estimated_cost_cents").eq("idempotency_key", key).maybeSingle();
        return row.error || !row.data ? null : Number(row.data.estimated_cost_cents);
      },
      async finalizeCost(key, actualCents) {
        const result = await admin.rpc("nxq_finalize_platform_usage", { target_idempotency_key: key, target_actual_cost_cents: actualCents, target_release: false });
        if (result.error) throw new Error("finalize failed");
      },
    };
    const ended = event.type === "call_cost" ? await handleCallCost(event, deps, { providerKey }) : await handleCallEnded(event, deps, { providerKey });
    await raise(ended.alerts);
    // A failure to settle is answered 5xx so the provider retries; the finish step is idempotent, so a retry never bills or creates a lead twice.
    if (!ended.ok) return respond({ ok: false, reason: ended.reason }, 503);
    return respond({ ok: true, status: ended.status });
  } catch {
    // A generic answer only: no database, provider or secret text ever reaches the caller.
    return respond({ ok: false, error: "The receptionist could not process this event." }, 500);
  }
});

function callsUrl(): string { return `${secret("SUPABASE_URL").replace(/\/+$/, "")}/functions/v1/receptionist-call-webhook`; }
function portalHeaders(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = new URL(Deno.env.get("NXQ_RECEPTIONIST_PORTAL_URL")?.trim() || "").origin; } catch { /* the button then does not work, calls do */ }
  return { ...headers, "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-terium-action", "Access-Control-Allow-Methods": "POST, OPTIONS", Vary: "Origin" };
}

// ----- the owner's "Set up the phone side" button (prepare.ts). -----
async function prepare(req: Request): Promise<Response> {
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: portalHeaders() });
  try {
    const url = secret("SUPABASE_URL"); const login = req.headers.get("authorization") || "";
    // Asked with the caller's own login, so the owner list and the two-step rule decide, not this function.
    const asCaller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")?.trim() || "", { auth: { persistSession: false }, global: { headers: { Authorization: login } } });
    const owner = login ? await asCaller.rpc("is_nxq_owner") : null;
    if (!owner || owner.error || owner.data !== true) return answer({ ok: false, reason: "owner_only" }, 403);
    const phoneKey = Deno.env.get("NXQ_RECEPTIONIST_PROVIDER_KEY")?.trim(); const aiKey = Deno.env.get("NXQ_RECEPTIONIST_AI_KEY")?.trim();
    if (!phoneKey || !aiKey) return answer({ ok: false, reason: phoneKey ? "ai_key_missing" : "phone_key_missing" });
    const admin = createClient(url, secret("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const row = await admin.from("receptionist_global_settings").select("phone_setup").eq("singleton", true).maybeSingle();
    if (row.error) throw new Error("settings");
    const done = await preparePhone({ phoneKey, aiKey, callsUrl: callsUrl(), saved: savedSetup(row.data?.phone_setup), now: new Date().toISOString() });
    if (!done.ok) return answer(done);
    const saved = await admin.from("receptionist_global_settings").update({ phone_setup: done.setup }).eq("singleton", true);
    if (saved.error) throw new Error("save");
    return answer({ ok: true, prepared_at: done.setup.preparedAt });
  } catch { return answer({ ok: false, reason: "broken" }, 500); }
}
