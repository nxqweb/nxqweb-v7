// store-card-checkout: a SHOPPER pays by card. No sign-in. Three actions: start (make the order and Stripe's payment page), check (did it work?), leave (came back
// without paying). Switched OFF by default (503). Setup steps: docs/drafts/functions/store-card-payments/README.md.
import { checkCardOrder, leaveCardOrder, startCardOrder } from "../_shared/store-card/core.ts";
import { adminClient, config, cors, readBody, realDeps, reply, switchedOn } from "../_shared/store-card/runtime.ts";
import { visitorFingerprintSource } from "../_shared/visitor-address.mjs";
import { serverKey } from "../_shared/database-keys.ts";

const LIMITS = { start: 12, check: 120, leave: 40 }; // per visitor and store, in an hour
async function fingerprint(req: Request) {
  const source = visitorFingerprintSource(serverKey(), req.headers);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return reply(req, { ok: false, reason: "post_only" }, 405);
  if (!switchedOn()) return reply(req, { ok: false, reason: "off" }, 503);
  try {
    const body = await readBody(req, 20_000);
    const action = body?.action === "start" || body?.action === "check" || body?.action === "leave" ? body.action : null;
    const slug = typeof body?.store === "string" ? body.store : "";
    if (!body || !action || !/^[a-z0-9-]{1,120}$/.test(slug)) return reply(req, { ok: false, reason: "request_invalid" }, 400);
    const admin = adminClient();
    const room = await admin.rpc("nxq_reserve_ingress_capacity", {
      target_scope_key: `store:${slug}`.slice(0, 120), target_operation_key: `store_card_${action}`, target_identity_hash: await fingerprint(req),
      target_units: 1, target_limit_units: LIMITS[action], target_window_seconds: 3600,
    });
    if (room.error || (room.data as { allowed?: boolean } | null)?.allowed !== true) return reply(req, { ok: false, reason: "too_many", message: "Too many tries. Please wait a little and try again.", retry: false }, 429);
    const deps = realDeps(admin);
    if (action === "start") return reply(req, await startCardOrder({ slug, items: body.items, customer: body.customer, from: req.headers.get("origin") ?? "" }, deps, config()));
    const input = { slug, sessionId: typeof body.session_id === "string" ? body.session_id : "" };
    return reply(req, action === "check" ? await checkCardOrder(input, deps, config()) : await leaveCardOrder(input, deps, config()));
  } catch {
    return reply(req, { ok: false, reason: "broken", retry: true }, 500); // never any error text from Stripe or the database
  }
});
