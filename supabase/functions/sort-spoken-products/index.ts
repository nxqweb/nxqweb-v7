// sort-spoken-products: a signed-in CLIENT with a shop sends the words they said or typed, an AI sorts them into product drafts. Nothing is saved here: the browser
// checks the answer against the words (src/lib/talkSorter.ts), shows the drafts, and the client saves them. Capped per client per month. Switched OFF by default (503).
// Settings and the order to switch it on: docs/drafts/functions/sort-spoken-products/README.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import { ANTHROPIC_PROTOCOL, anthropicHeaders, anthropicOutput, anthropicPayload } from "../_shared/anthropic-messages.ts";
import { requirePublicHttpsUrl } from "../_shared/outbound-security.ts";
import { DEFAULT_MODEL, sortWords, type Asked, type Deps, type Taken } from "./core.ts";
import { withTwoStep } from "../_shared/two-step.ts";

const AI_TIMEOUT_MS = 45_000;
const optional = (name: string) => Deno.env.get(name)?.trim() || "";
const setting = (name: string) => { const value = optional(name); if (!value) throw new Error(`Missing protected setting: ${name}`); return value; };
const switchedOn = () => optional("PRODUCT_SORTER_ENABLED").toLowerCase() === "true";

// Browser callers: only the portal's own address, and answers are never cached.
function headers(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = new URL(optional("PRODUCT_SORTER_PORTAL_URL")).origin; } catch { /* switched off */ }
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin" };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });

const adminClient = () => createClient(setting("SUPABASE_URL"), setting("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

function realDeps(admin: ReturnType<typeof adminClient>): Deps {
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await admin.rpc(name, args);
    if (result.error) throw new Error("database call failed");
    return result.data as unknown;
  };
  return {
    take: async (clientId) => await call("nxq_talk_sort_take", { client_uuid: clientId }) as Taken,
    giveBack: async (clientId) => { await call("nxq_talk_sort_give_back", { client_uuid: clientId }); },
    async ask(system, user, schema, maxTokens): Promise<Asked> {
      const aiToken = optional("NXQ_AI_MODEL_PROVIDER_TOKEN");
      if (optional("NXQ_AI_MODEL_PROVIDER_PROTOCOL") !== ANTHROPIC_PROTOCOL || !aiToken) return { state: "not_spent" };
      let url: string;
      try { url = requirePublicHttpsUrl(optional("NXQ_AI_MODEL_PROVIDER_URL"), "AI model provider URL").toString(); } catch { return { state: "not_spent" }; }
      // The platform's own monthly money limit and emergency stop come first. It counts whole cents, so each use is written down as 1 cent (the real cost is lower).
      const key = `talk-sort:${crypto.randomUUID()}`;
      const reserved = await admin.rpc("nxq_reserve_platform_usage", { target_operation_key: "talk_to_add_sort", target_estimated_cost_cents: 1, target_idempotency_key: key, target_metadata: {} });
      if (reserved.error || reserved.data?.allowed !== true) return { state: "not_spent" };
      const settle = async (release: boolean) => { await admin.rpc("nxq_finalize_platform_usage", { target_idempotency_key: key, target_actual_cost_cents: release ? null : 1, target_release: release }); };
      const payload = anthropicPayload({ model: optional("PRODUCT_SORTER_MODEL") || DEFAULT_MODEL, system, user, schema: schema as Record<string, unknown>, maxTokens });
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);
      let refused = false; // the AI service said no before doing any work: nothing to pay
      try {
        const answer = await fetch(url, {
          method: "POST", redirect: "error", signal: controller.signal, headers: anthropicHeaders(aiToken),
          body: JSON.stringify({ ...payload, output_config: { ...payload.output_config, effort: "low" } }),
        });
        const body = await answer.text();
        if (!answer.ok) { refused = true; return { state: "not_spent" }; }
        try { return { state: "answered", output: anthropicOutput(JSON.parse(body.slice(0, 256_000)), "refused") }; } catch { return { state: "spent" }; }
      } finally {
        clearTimeout(timer);
        await settle(refused);
      }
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
    const client = await admin.from("clients").select("id,status").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply({ ok: false, reason: "client_not_allowed" }, 403);
    const text = await req.text();
    let body: Record<string, unknown> | null = null;
    if (text.length <= 60_000) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed; } catch { /* answered below */ } }
    return reply(await sortWords(String(client.data.id), body, realDeps(admin)));
  } catch {
    // Never log or pass on the details: they could hold the client's words.
    console.error("sort-spoken-products: a request could not be finished.");
    return reply({ ok: false, reason: "unavailable" }, 500);
  }
});
