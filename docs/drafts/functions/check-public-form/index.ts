// check-public-form: asked by the booking page, the store checkout and the store request form right before they send. It looks at the hidden box,
// the bot check (when its key exists) and how much this visitor has already sent, writes down what it stopped, and hands a good visitor a one-use pass.
// It never sees names, emails or messages: only which form, which page, the bot-check token and whether the hidden box was filled in.
// Draft, NOT in supabase/functions yet: see README.md in this folder ("Adopting"), every step is gated.
import { createClient } from "../_shared/database-client.ts";
import { trustedVisitorAddress } from "../_shared/visitor-address.mjs";
import { checkPublicForm, MAX_BODY_BYTES, type CheckResult, type Deps } from "./core.ts";
import { serverKey } from "../_shared/database-keys.ts";

// Any site may ask: there are no cookies here, and an answer is only worth something together with the form it belongs to.
const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const VERIFY_TIMEOUT_MS = 5_000;
function secret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}

async function verifyToken(key: string, token: string, address: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const res = await fetch(VERIFY_URL, { method: "POST", redirect: "error", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret: key, response: token, ...(address ? { remoteip: address } : {}) }) });
    if (!res.ok) throw new Error(`Bot check service answered ${res.status}.`);
    const body = await res.json() as { success?: boolean; "error-codes"?: string[] };
    // A wrong or missing key is our mistake, not the visitor's.
    if (body["error-codes"]?.some((code) => /secret/.test(code))) { console.error("The bot-check key was not accepted."); throw new Error("Bot check key problem."); }
    return body.success === true;
  } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return respond({ allowed: false, error: "Method not allowed." }, 405);
  if (Number(req.headers.get("content-length") || "0") > MAX_BODY_BYTES) return respond({ allowed: false, error: "Request body is too large." }, 413);
  const raw = await req.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return respond({ allowed: false, error: "Request body is too large." }, 413);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return respond({ allowed: false, error: "Request body must be valid JSON." }, 400); }

  try {
    const admin = createClient(secret("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
    const key = Deno.env.get("NXQ_FORM_CHECK_SECRET")?.trim() || "";
    const deps: Deps = {
      verifyToken: key ? (token, address) => verifyToken(key, token, address) : null,
      async check({ kind, slug, address, verdict }) {
        const result = await admin.rpc("nxq_shield_form_check", { p_kind: kind, p_slug: slug, p_visitor_address: address, p_verdict: verdict });
        if (result.error) throw new Error(result.error.message);
        return result.data as CheckResult;
      },
    };
    const answer = await checkPublicForm(payload, trustedVisitorAddress(req.headers), deps);
    return respond(answer.body, answer.status);
  } catch (error) {
    console.error("Form check failed:", error instanceof Error ? error.message : "unknown error");
    return respond({ allowed: false, error: "The form check is unavailable right now." }, 503);
  }
});
