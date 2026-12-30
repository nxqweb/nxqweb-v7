// answer-portal-help: a signed-in CLIENT asks something in the Help window that the prepared answers do not cover. One AI call, checked by plain code, or "none" and the page offers a person.
// Nothing is saved, changed or logged here. OFF unless PORTAL_HELP_AI_ENABLED is "true". Settings and the order to switch it on: README.md next to this file.
import { createClient } from "../_shared/database-client.ts";
import { aiAnswer, aiCall, resolveFeatureAi } from "../_shared/ai-provider.ts";
import { anthropicOutput } from "../_shared/anthropic-messages.ts";
import { withTwoStep } from "../_shared/two-step.ts";
import type { Called } from "../answer-site-question/ai-core.ts";
import { answerHelp, DEFAULT_MODEL, type Account, type Deps } from "./core.ts";
import { serverKey } from "../_shared/database-keys.ts";

const AI_TIMEOUT_MS = 18_000; // the page waits 25 seconds
const optional = (name: string) => Deno.env.get(name)?.trim() || "";
const setting = (name: string) => { const value = optional(name); if (!value) throw new Error(`Missing protected setting: ${name}`); return value; };
const provider = () => resolveFeatureAi((name) => Deno.env.get(name), "PORTAL_HELP_AI_MODEL", DEFAULT_MODEL).ai;
const switchedOn = () => optional("PORTAL_HELP_AI_ENABLED").toLowerCase() === "true" && Boolean(provider());

// Browser callers: only the portal's own address, and answers are never cached.
function headers(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = new URL(optional("PORTAL_HELP_PORTAL_URL")).origin; } catch { /* switched off */ }
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin" };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });
const adminClient = () => createClient(setting("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
const CLOSED_CHANGES = ["published", "cancelled", "failed", "declined", "rejected", "completed"];

function realDeps(admin: ReturnType<typeof adminClient>, client: { id: string; billing_status: string | null }): Deps {
  const ai = provider()!;
  return {
    // An AI of our own has no price list: it is counted at the price of our usual model. aiCall() puts in its real name.
    model: ai.claude ? ai.model : DEFAULT_MODEL,
    staffOn: optional("PORTAL_HELP_STAFF_LOGINS_ON").toLowerCase() === "true",
    async within(who, name, most, seconds, uses = 1) {
      const counted = await admin.rpc("nxq_reserve_ingress_capacity", {
        target_scope_key: who === "client" ? `portal-help:${client.id}` : "portal-help", target_operation_key: `portal_help_${name}`, target_identity_hash: who, target_units: uses, target_limit_units: most, target_window_seconds: seconds,
      });
      return !counted.error && counted.data?.allowed === true; // a counter that cannot be read stops the AI, never the prepared answers
    },
    // Only states, never names, amounts, addresses or messages.
    async account(): Promise<Account | null> {
      const [parts, store, booking, domain, changes] = await Promise.all([
        admin.from("client_products").select("product_family_slug,tier_key,status").eq("client_id", client.id).limit(10),
        admin.from("commerce_storefronts").select("status").eq("client_id", client.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("booking_workspaces").select("public_enabled").eq("client_id", client.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("client_domains").select("status,action_required_message").eq("client_id", client.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
        admin.from("website_change_requests").select("status").eq("client_id", client.id).order("created_at", { ascending: false }).limit(50),
      ]);
      if (parts.error || store.error || booking.error || domain.error || changes.error) return null;
      const asked = (changes.data ?? []).map((row) => String(row.status));
      return {
        parts: (parts.data ?? []).filter((row) => row.status !== "cancelled").map((row) => ({ product: String(row.product_family_slug), tier: String(row.tier_key ?? ""), status: String(row.status) })),
        billing: String(client.billing_status ?? ""),
        store: store.data ? String(store.data.status) : null,
        bookingOn: booking.data ? booking.data.public_enabled === true : null,
        domain: domain.data ? { status: String(domain.data.status), todo: String(domain.data.action_required_message ?? "") } : null,
        changes: asked.length ? { open: asked.filter((status) => !CLOSED_CHANGES.includes(status)).length, last: asked[0] } : null,
      };
    },
    // Terium pays for help, not the client's own AI allowance. The platform's monthly money limit and emergency stop come first. It counts whole cents.
    async hold(micros) {
      const key = `portal-help:${crypto.randomUUID()}`;
      const held = await admin.rpc("nxq_reserve_platform_usage", { target_operation_key: "portal_help", target_estimated_cost_cents: Math.ceil(micros / 10_000), target_idempotency_key: key, target_metadata: {} });
      return !held.error && held.data?.allowed === true ? key : null;
    },
    async settle(hold, micros) {
      await admin.rpc("nxq_finalize_platform_usage", { target_idempotency_key: hold, target_actual_cost_cents: micros === null ? null : Math.ceil(micros / 10_000), target_release: micros === null });
    },
    async call(request): Promise<Called> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
      try {
        const answer = await fetch(ai.url, { ...aiCall(ai, request), signal: controller.signal });
        const body = await answer.text();
        if (!answer.ok) return { state: "refused" };
        let usage: Record<string, unknown> | null = null;
        try {
          const root = aiAnswer(ai, JSON.parse(body.slice(0, 256_000)));
          usage = root.usage && typeof root.usage === "object" ? root.usage as Record<string, unknown> : null;
          return { state: "answered", output: JSON.parse(anthropicOutput(root, "refused")), usage };
        } catch { return { state: "unusable", usage }; }
      } finally { clearTimeout(timer); }
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
  if (req.method !== "POST") return reply({ ok: false, reason: "post_only" }, 405);
  if (!switchedOn()) return reply({ ok: false, reason: "off" }, 503);
  try {
    const admin = adminClient();
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    const signedIn = await withTwoStep(req, admin.auth.getUser(token));
    const user = signedIn.data.user;
    if (signedIn.error || !user) return reply({ ok: false, reason: "sign_in" }, 401);
    const client = await admin.from("clients").select("id,status,billing_status").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply({ ok: false, reason: "client_not_allowed" }, 403);
    const text = await req.text();
    let body: Record<string, unknown> = {};
    if (text.length <= 8_000) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed; } catch { /* an empty question is answered below */ } }
    return reply({ ok: true, ...await answerHelp({ question: body.question, earlier: body.earlier }, realDeps(admin, { id: String(client.data.id), billing_status: client.data.billing_status })) });
  } catch {
    console.error("answer-portal-help: a request could not be finished."); // never the details: they could hold a client's words
    return reply({ ok: false, reason: "unavailable" }, 500);
  }
});
