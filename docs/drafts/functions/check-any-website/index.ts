// check-any-website: the free website check on our public site. A visitor types an address, this opens that site's front page once and answers with plain facts.
// No AI and no cost per check. The address and the report are never written down: only counters with scrambled names, which the clean-up removes after two days.
// Draft, NOT in supabase/functions yet: see README.md in this folder ("Adopting"), every step is gated.
import { createClient } from "../_shared/database-client.ts";
import { visitorFingerprintSource } from "../_shared/visitor-address.mjs";
import { checkWebsite, OUR_NAME } from "../_shared/website-check.mjs";
import { serverKey } from "../_shared/database-keys.ts";

const headers = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const MAX_BODY_BYTES = 1_024;
const TOTAL_MS = 15_000;
function secret(name: string) {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing protected secret: ${name}`);
  return value;
}
async function scrambled(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// Reads no more than the limit, however much the other side sends.
async function readSome(res: Response, most: number) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (size < most) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel().catch(() => undefined);
  return text;
}

async function numbers(host: string, signal: AbortSignal) {
  const lists = await Promise.all(["A", "AAAA"].map(async (type) => {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(host)}&type=${type}`, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`The address book answered ${res.status}.`);
    const body = await res.json() as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).filter((row) => row.type === 1 || row.type === 28).map((row) => row.data);
  }));
  return lists.flat();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return respond({ ok: false, reason: "unavailable" }, 405);
  if (Number(req.headers.get("content-length") || "0") > MAX_BODY_BYTES) return respond({ ok: false, reason: "bad_address" }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return respond({ ok: false, reason: "bad_address" }, 413);
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return respond({ ok: false, reason: "bad_address" }, 400); }

  const signal = AbortSignal.timeout(TOTAL_MS);
  try {
    const admin = createClient(secret("SUPABASE_URL"), serverKey(), { auth: { persistSession: false } });
    const salt = secret("NXQ_LEAD_FINGERPRINT_SALT");
    const visitor = await scrambled(`website-check|${visitorFingerprintSource(salt, req.headers)}`);
    const answer = await checkWebsite(payload, {
      year: new Date().getUTCFullYear(),
      async reserve(what: "visitor" | "site" | "all", who: string, limit: number, seconds: number) {
        const identity = what === "visitor" ? visitor : what === "site" ? await scrambled(`${salt}|site|${who}`) : "all";
        const result = await admin.rpc("nxq_reserve_ingress_capacity", { target_scope_key: "website-check", target_operation_key: `${what}:${seconds}`, target_identity_hash: identity, target_units: 1, target_limit_units: limit, target_window_seconds: seconds });
        if (result.error) throw new Error(result.error.message); // without a working limit nothing is opened
        return result.data?.allowed === true;
      },
      numbers: (host: string) => numbers(host, signal),
      async get(url: URL, most: number) {
        const began = performance.now();
        const res = await fetch(url, { redirect: "manual", signal, headers: { "User-Agent": `${OUR_NAME}/1.0`, Accept: "text/html,*/*;q=0.5" } });
        const ms = performance.now() - began;
        return { status: res.status, headers: res.headers, text: await readSome(res, most), ms };
      },
    });
    return respond(answer);
  } catch (error) {
    // never the address that was typed
    console.error("Website check failed:", error instanceof Error ? error.name : "unknown error");
    return respond({ ok: false, reason: signal.aborted ? "too_slow" : "unavailable" });
  }
});
