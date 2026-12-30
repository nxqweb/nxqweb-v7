// google-business: a signed-in CLIENT connects their own Google Business Profile, compares it with their confirmed details, and sends changes they approved.
// The client is worked out from the sign-in, never from the request. Switched OFF by default (503).
// Draft, NOT in supabase/functions: see README.md in this folder ("Adopting"), every step is gated.
import { createClient } from "../_shared/database-client.ts";
import { handle, type Deps, type State } from "./core.ts";
import type { Facts, HoursRow, Request as GoogleRequest, Settings } from "./google.ts";
import { serverKey } from "../_shared/database-keys.ts";

const GOOGLE_TIMEOUT_MS = 15_000;
const HOSTS = new Set(["oauth2.googleapis.com", "mybusinessaccountmanagement.googleapis.com", "mybusinessbusinessinformation.googleapis.com"]);
const setting = (name: string) => {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected setting: ${name}`);
  return value;
};
const switchedOn = () => Deno.env.get("GOOGLE_BUSINESS_ENABLED")?.trim().toLowerCase() === "true";
function settings(): Settings {
  const returnUrl = setting("GOOGLE_BUSINESS_RETURN_URL");
  const url = new URL(returnUrl);
  if (url.protocol !== "https:" || url.pathname !== "/client/google" || url.search || url.hash) throw new Error("GOOGLE_BUSINESS_RETURN_URL must be the https address of /client/google.");
  return { clientId: setting("GOOGLE_BUSINESS_CLIENT_ID"), clientSecret: setting("GOOGLE_BUSINESS_CLIENT_SECRET"), returnUrl };
}

// Browser callers: only the portal's own address, and answers are never cached.
function headers(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = new URL(Deno.env.get("GOOGLE_BUSINESS_RETURN_URL") || "").origin; } catch { /* switched off */ }
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin" };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });

async function send(request: GoogleRequest) {
  if (!HOSTS.has(new URL(request.url).hostname)) throw new Error("unexpected host");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GOOGLE_TIMEOUT_MS);
  try {
    const answer = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, redirect: "error", signal: controller.signal });
    const text = (await answer.text()).slice(0, 1_000_000);
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { /* an answer that is not JSON has nothing for us */ }
    return { status: answer.status, body };
  } finally { clearTimeout(timer); }
}

const adminClient = () => createClient(setting("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
function realDeps(admin: ReturnType<typeof adminClient>): Deps {
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await admin.rpc(name, args);
    if (result.error) throw new Error("database call failed");
    return result.data as unknown;
  };
  return {
    state: async (clientId) => await call("google_profile_state", { client_uuid: clientId }) as State,
    async facts(clientId): Promise<Facts | null> {
      const result = await admin.from("client_business_facts").select("name,phone,website,description,by_appointment,hours").eq("client_id", clientId).maybeSingle();
      if (result.error) throw new Error("database call failed");
      const row = result.data;
      return row ? { name: String(row.name ?? ""), phone: String(row.phone ?? ""), website: String(row.website ?? ""), description: String(row.description ?? ""), byAppointment: row.by_appointment === true, hours: (Array.isArray(row.hours) ? row.hours : []) as HoursRow[] } : null;
    },
    signInStart: async (clientId, userId, stateHash, version) => { await call("google_signin_start", { client_uuid: clientId, user_uuid: userId, state_hash_value: stateHash, consent_version_value: version }); },
    signInTake: async (clientId, userId, stateHash) => await call("google_signin_take", { client_uuid: clientId, user_uuid: userId, state_hash_value: stateHash }) as string | null,
    connect: async (clientId, userId, token, version) => { await call("google_profile_connect", { client_uuid: clientId, user_uuid: userId, token_value: token, consent_version_value: version }); },
    token: async (clientId) => await call("google_profile_token", { client_uuid: clientId }) as string | null,
    choose: async (clientId, locationId) => await call("google_profile_choose", { client_uuid: clientId, location_value: locationId }) === true,
    event: async (clientId, event) => { await call("google_profile_event", { client_uuid: clientId, kind_value: event.kind, fields_value: event.fields ?? [], by_value: event.by ?? "client", marks_value: event.marks ?? {}, consent_version_value: event.consentVersion ?? null }); },
    send,
    random: () => [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
  if (req.method !== "POST") return reply({ ok: false, reason: "post_only" }, 405);
  if (!switchedOn()) return reply({ ok: false, reason: "off" }, 503);
  try {
    const admin = adminClient();
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    const signedIn = await admin.auth.getUser(token);
    const user = signedIn.data.user;
    if (signedIn.error || !user) return reply({ ok: false, reason: "sign_in" }, 401);
    const client = await admin.from("clients").select("id,status").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply({ ok: false, reason: "client_not_allowed" }, 403);
    const text = await req.text();
    let body: Record<string, unknown> | null = null;
    if (text.length <= 10_000) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed; } catch { /* answered below */ } }
    return reply(await handle({ clientId: String(client.data.id), userId: user.id }, body, realDeps(admin), settings()));
  } catch {
    // Never log or pass on the details: they could hold a sign-in token.
    console.error("google-business: a request could not be finished.");
    return reply({ ok: false, reason: "broken" }, 500);
  }
});
