// calendar-connect: a signed-in CLIENT connects the calendar they already use (by private link, or by signing in at Google), and a timer looks at connected calendars again.
// The client is worked out from the sign-in, never from the request. Switched OFF by default (503).
// Draft, NOT in supabase/functions: see README.md in this folder ("Adopting"), every step is gated.
import { createClient } from "../_shared/database-client.ts";
import ICAL from "npm:ical.js@2.2.1";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import { handle, lookAgain, type Claimed, type Deps, type Fetched } from "./core.ts";
import type { Request as GoogleRequest, Outgoing, Settings } from "./google.ts";
import { mayFollow, type Source } from "./links.ts";
import { serverKey } from "../_shared/database-keys.ts";

const TIMEOUT_MS = 15_000;
const MAX_FILE_BYTES = 6_000_000;
const HOSTS = new Set(["oauth2.googleapis.com", "www.googleapis.com"]);
const setting = (name: string) => {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected setting: ${name}`);
  return value;
};
const optional = (name: string) => Deno.env.get(name)?.trim() || "";
const portal = () => { const url = new URL(setting("CALENDAR_CONNECT_PORTAL_URL")); if (url.protocol !== "https:") throw new Error("CALENDAR_CONNECT_PORTAL_URL must be an https address."); return url.origin; };
// Without the two Google keys the links still work; the page then does not offer the sign-in.
function googleSettings(): Settings | null {
  const clientId = optional("GOOGLE_CALENDAR_CLIENT_ID"); const clientSecret = optional("GOOGLE_CALENDAR_CLIENT_SECRET");
  return clientId && clientSecret ? { clientId, clientSecret, returnUrl: `${portal()}/client/receptionist` } : null;
}
function headers(): Record<string, string> {
  let origin = "https://invalid.local";
  try { origin = portal(); } catch { /* switched off */ }
  return { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Cache-Control": "no-store", "Content-Type": "application/json", Vary: "Origin" };
}
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers() });

// Reads at most `max` bytes; null when there are more.
async function readText(answer: Response, max: number): Promise<string | null> {
  const reader = answer.body?.getReader(); if (!reader) return "";
  const decoder = new TextDecoder(); let text = ""; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    total += value.length;
    if (total > max) { await reader.cancel(); return null; }
    text += decoder.decode(value, { stream: true });
  }
}
async function openLink(source: Source, first: string): Promise<Fetched> {
  let url = first;
  try {
    for (let hop = 0; hop < 3; hop += 1) {
      // Redirects are followed by hand, and only to another calendar address of the same kind (links.ts).
      const answer = await fetch(url, { headers: { Accept: "text/calendar" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (answer.status >= 300 && answer.status < 400) {
        await answer.body?.cancel();
        const next = mayFollow(source, url, answer.headers.get("location"));
        if (!next) return { ok: false, reason: "gone" };
        url = next; continue;
      }
      if (!answer.ok) { await answer.body?.cancel(); return { ok: false, reason: answer.status === 429 || answer.status >= 500 ? "unreachable" : "gone" }; }
      const text = await readText(answer, MAX_FILE_BYTES);
      return text === null ? { ok: false, reason: "too_big" } : { ok: true, text };
    }
    return { ok: false, reason: "gone" };
  } catch { return { ok: false, reason: "unreachable" }; }
}
async function send(request: GoogleRequest) {
  if (!HOSTS.has(new URL(request.url).hostname)) throw new Error("unexpected host");
  const answer = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  let body: unknown = null;
  try { body = JSON.parse(await readText(answer, 2_000_000) ?? ""); } catch { /* an answer that is not JSON has nothing for us */ }
  return { status: answer.status, body };
}

const adminClient = () => createClient(setting("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
function realDeps(admin: ReturnType<typeof adminClient>): Deps {
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await admin.rpc(name, args);
    if (result.error) throw new Error("database call failed");
    return result.data as unknown;
  };
  return {
    signInStart: async (client, user, hash, agreed) => { await call("calendar_signin_start", { p_client: client, p_user: user, p_state_hash: hash, p_agreed: agreed }); },
    signInTake: async (client, user, hash) => await call("calendar_signin_take", { p_client: client, p_user: user, p_state_hash: hash }) as string | null,
    connect: async (client, user, source, kind, secret, agreed) => { await call("calendar_connect", { p_client: client, p_user: user, p_source: source, p_kind: kind, p_secret: secret, p_agreed: agreed }); },
    claim: async (limit, client, source) => await call("calendar_claim", { p_limit: limit, p_client: client, p_source: source }) as Claimed[],
    storeBusy: async (client, source, rows) => { await call("calendar_store_busy", { p_client: client, p_source: source, p_rows: rows }); },
    noteProblem: async (client, source, problem) => { await call("calendar_note_problem", { p_client: client, p_source: source, p_problem: problem }); },
    secretOf: async (client, source) => await call("calendar_secret", { p_client: client, p_source: source }) as { kind: string; secret: string } | null,
    disconnect: async (client, source) => { await call("calendar_disconnect", { p_client: client, p_source: source }); },
    setOwn: async (client, calendar) => { await call("calendar_set_own", { p_client: client, p_calendar: calendar }); },
    outgoing: async (client) => await call("calendar_outgoing", { p_client: client }) as { write: Outgoing[]; remove: string[] },
    markSent: async (client, written, removed) => { await call("calendar_mark_sent", { p_client: client, p_written: written, p_removed: removed }); },
    openLink, send, ical: ICAL, now: () => Date.now(),
    random: () => [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: headers() });
  if (req.method !== "POST") return reply({ ok: false, reason: "post_only" }, 405);
  if (optional("CALENDAR_CONNECT_ENABLED").toLowerCase() !== "true") return reply({ ok: false, reason: "off" }, 503);
  try {
    const admin = adminClient(); const deps = realDeps(admin);
    const worker = req.headers.get("x-nxq-worker-token");
    if (worker !== null) {
      if (!(await constantTimeEqual(worker, setting("NXQ_AUTOMATION_WORKER_TOKEN")))) return reply({ ok: false, reason: "unauthorized" }, 401);
      return reply({ ok: true, ...await lookAgain(deps, googleSettings(), 5) });
    }
    const signedIn = await admin.auth.getUser(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "");
    const user = signedIn.data.user;
    if (signedIn.error || !user) return reply({ ok: false, reason: "sign_in" }, 401);
    const client = await admin.from("clients").select("id,status").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply({ ok: false, reason: "client_not_allowed" }, 403);
    const text = await req.text(); let body: Record<string, unknown> | null = null;
    if (text.length <= 10_000) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed; } catch { /* answered as a bad request */ } }
    return reply(await handle({ clientId: String(client.data.id), userId: user.id }, body, deps, googleSettings()));
  } catch {
    // Never log or pass on the details: they could hold a private link or a sign-in.
    console.error("calendar-connect: a request could not be finished.");
    return reply({ ok: false, reason: "broken" }, 500);
  }
});
