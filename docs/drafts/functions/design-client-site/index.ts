// design-client-site: a signed-in, paying CLIENT describes their website, picks one of three ideas, and Claude draws their home page from zero in a sealed room (_shared/drawing-room.mjs). The steps are in _shared/ai-designer-steps.mjs.
// Nothing is built or published here. Every AI call and every drawing is held against the client's monthly allowance first (draft 54) and settled at its real cost. Switched OFF by default (503).
// Settings and the order to switch it on: docs/drafts/functions/design-client-site/README.md.
import { createClient } from "../_shared/database-client.ts";
import { parse } from "npm:acorn@8.17.0";
import { aiSettings, resolveAi } from "../_shared/ai-provider.ts";
import { anthropicHeaders, anthropicOutput, anthropicPayload } from "../_shared/anthropic-messages.ts";
import { readBusiness, setupField } from "../_shared/client-brief-facts.mjs";
import { COLOR_REPORT_LABEL } from "../_shared/design-mixer.mjs";
import { maxMicros, MODELS, realMicros, STEPS } from "../_shared/ai-prices.mjs";
import { choosePages } from "../_shared/multi-page.mjs";
import { suggestedPages } from "../_shared/page-plan.mjs";
import { withTwoStep } from "../_shared/two-step.ts";
import { drawingRoom } from "../_shared/drawing-room.mjs";
import { designStep, publicView, readWork } from "../_shared/ai-designer-steps.mjs";
import { serverKey } from "../_shared/database-keys.ts";

type Request_ = { step: keyof typeof STEPS; system: string; user: string; schema: Record<string, unknown>; pictures?: { wide: string[]; phone: string[] } };
type Asked = { state: "answered"; output: unknown } | { state: "stopped"; reason: string } | { state: "failed" };
const AI_TIMEOUT_MS: Record<string, number> = { questions: 60_000, ideas: 130_000, review: 80_000 }; // a function may run for 150 seconds, and a review comes after a download; the lock in the database is a little longer than that
const optional = (name: string) => Deno.env.get(name)?.trim() || "";
const setting = (name: string) => { const value = optional(name); if (!value) throw new Error(`Missing protected setting: ${name}`); return value; };
const switchedOn = () => optional("SITE_DESIGNER_ENABLED").toLowerCase() === "true";

// Browser callers: only the portal's own address, and answers are never cached.
function headers(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = new URL(optional("SITE_DESIGNER_PORTAL_URL")).origin; } catch { /* switched off */ }
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin" };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });
const adminClient = () => createClient(setting("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
type Admin = ReturnType<typeof adminClient>;
async function call(admin: Admin, name: string, args: Record<string, unknown>) {
  const result = await admin.rpc(name, args);
  if (result.error) throw new Error("database call failed");
  return result.data;
}

// The designer works with Claude only (it draws in a room on Claude's side), so a key for an AI of our own is never sent there: then it is simply off.
const theClaude = () => { const { ai } = resolveAi(aiSettings((name) => Deno.env.get(name))); return ai?.claude ? ai : null; };

async function askClaude(admin: Admin, clientId: string, request: Request_, key: string): Promise<Asked> {
  const claude = theClaude();
  if (!claude) return { state: "stopped", reason: "switched_off" };
  const { who, maxTokens, effort } = STEPS[request.step];
  const most = maxMicros(request.step, request.system, request.user, (request.pictures?.wide.length ?? 0) + (request.pictures?.phone.length ?? 0));
  const held = await call(admin, "nxq_ai_hold", { target_client_id: clientId, target_feature: "site_designer", target_max_micros: most, target_hold_key: key });
  if (held?.allowed !== true) return { state: "stopped", reason: String(held?.reason || "switched_off") };
  if (held.repeated === true) return { state: "failed" }; // never pay for the same call twice
  let cost: number | null = most; // until we know better the whole hold counts
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS[request.step]);
  try {
    const pictures = [...request.pictures?.wide ?? [], ...request.pictures?.phone ?? []].map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } }));
    const payload = anthropicPayload({ model: MODELS[who].model, system: request.system, user: request.user, schema: request.schema, maxTokens });
    const answer = await fetch(claude.url, { method: "POST", redirect: "error", signal: controller.signal, headers: anthropicHeaders(claude.token), body: JSON.stringify({ ...payload, ...(pictures.length ? { messages: [{ role: "user", content: [...pictures, { type: "text", text: request.user }] }] } : {}), output_config: { ...payload.output_config, effort } }) });
    const text = await answer.text();
    if (!answer.ok) { cost = null; return { state: "failed" }; } // turned down before doing any work
    const root = JSON.parse(text.slice(0, 512_000));
    if (root.usage) cost = Math.min(most, realMicros(request.step, root.usage));
    return { state: "answered", output: JSON.parse(anthropicOutput(root, "refused")) };
  } catch {
    return { state: "failed" };
  } finally {
    clearTimeout(timer);
    await call(admin, "nxq_ai_settle", { target_client_id: clientId, target_hold_key: key, target_actual_micros: cost });
  }
}

// The money for a drawing: held in full before the room opens, settled when it is finished, in a later request.
async function holdFor(admin: Admin, clientId: string, key: string, micros: number): Promise<string> {
  const held = await call(admin, "nxq_ai_hold", { target_client_id: clientId, target_feature: "site_designer", target_max_micros: Math.ceil(micros), target_hold_key: `${clientId}:${key}` });
  return held?.allowed === true && held.repeated !== true ? "" : String(held?.reason || "switched_off");
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
  if (req.method !== "POST") return reply({ ok: false, reason: "post_only" }, 405);
  if (!switchedOn()) return reply({ ok: false, reason: "off" }, 503);
  try {
    const admin = adminClient();
    const signedIn = await withTwoStep(req, admin.auth.getUser(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || ""));
    if (signedIn.error || !signedIn.data.user) return reply({ ok: false, reason: "sign_in" }, 401);
    const client = await admin.from("clients").select("id,status,business_name,business_type,service_area,notes,product_tier_id").eq("auth_user_id", signedIn.data.user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply({ ok: false, reason: "client_not_allowed" }, 403);
    const text = await req.text(); let body: Record<string, unknown> | null = null;
    if (text.length <= 40_000) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed; } catch { /* turned down below */ } }
    if (!body) return reply({ ok: false, reason: "request_invalid" }, 400);

    const clientId = String(client.data.id);
    const intake = await admin.from("client_intakes").select("business_name,business_type,service_area,services,goals").eq("client_id", clientId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (intake.error) throw new Error("database call failed");
    const tier = client.data.product_tier_id ? await admin.from("product_family_tiers").select("tier_key").eq("id", client.data.product_tier_id).maybeSingle() : null;
    if (tier?.error) throw new Error("database call failed");
    const read = readBusiness(client.data, intake.data);
    const business = { name: read.businessName, type: read.businessType, area: read.serviceArea, services: read.services, goals: read.goals, brandColor: setupField(read.setupFields, COLOR_REPORT_LABEL), pages: choosePages(suggestedPages(read.services, read.businessType), String(tier?.data?.tier_key || "starter")) }; // the same pages the planner picks
    if (!business.name || !business.type || !business.services.length) return reply({ ok: false, reason: "setup_first" });

    const taken = await call(admin, "nxq_site_design_take", { target_client_id: clientId });
    if (taken.busy) return reply({ ok: body.action === "state", reason: "busy", ...publicView(readWork(taken.work), business), busy: true });
    const save = async (work: unknown, mark: unknown, finished = false) => { if (await call(admin, "nxq_site_design_save", { target_client_id: clientId, lock_token: taken.token, new_work: work, new_mark: mark ?? null, finished }) !== true) throw new Error("the lock was lost"); };
    const token = theClaude()?.token || ""; const drawing = async (act: string, value: unknown = null) => { if (await call(admin, "nxq_site_drawing_put", { target_client_id: clientId, lock_token: taken.token, act, new_drawing: value }) !== true) throw new Error("the lock was lost"); };
    try {
      return reply(await designStep(body, {
        business, work: taken.work, save: (work: unknown, mark?: unknown) => save(work, mark),
        ask: (request: Request_, key: string) => askClaude(admin, clientId, request, `${clientId}:${key}`),
        hold: (key: string, micros: number) => (!token ? Promise.resolve("switched_off") : holdFor(admin, clientId, key, micros)),
        settle: (key: string, micros: number | null) => call(admin, "nxq_ai_settle", { target_client_id: clientId, target_hold_key: `${clientId}:${key}`, target_actual_micros: micros === null ? null : Math.round(micros) }),
        roomKey: (key: string) => `${taken.token}:${key}`, // tells Anthropic nothing about who the client is
        room: drawingRoom({ token, fetch }), parse, now: Date.now,
        store: { put: (value: unknown) => drawing("put", value), take: () => drawing("take"), drop: () => drawing("drop"), get: (which: string) => call(admin, "nxq_site_drawing_get", { target_client_id: clientId, which }) },
        others: async () => await call(admin, "nxq_site_design_marks", { target_client_id: clientId }) ?? [],
      }));
    } finally {
      await save(null, null, true).catch(() => undefined); // it lets go by itself after a while
    }
  } catch {
    // Never log or pass on the details: they could hold the client's words.
    console.error("design-client-site: a request could not be finished.");
    return reply({ ok: false, reason: "unavailable" }, 500);
  }
});
