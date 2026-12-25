// store-card-account: a signed-in CLIENT connects their own Stripe account, checks it, switches card checkout on or off, and refunds an order.
// The client is worked out from the sign-in, never from the request. Switched OFF by default (503). Setup steps: docs/drafts/functions/store-card-payments/README.md.
import { connectAccount, refreshAccount, refundOrder, switchCards } from "../_shared/store-card/core.ts";
import { adminClient, config, cors, readBody, realDeps, reply, switchedOn } from "../_shared/store-card/runtime.ts";
import { withTwoStep } from "../_shared/two-step.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return reply(req, { ok: false, reason: "post_only" }, 405);
  if (!switchedOn()) return reply(req, { ok: false, reason: "off" }, 503);
  try {
    const admin = adminClient();
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || "";
    const signedIn = await withTwoStep(req, admin.auth.getUser(token));
    const user = signedIn.data.user;
    if (signedIn.error || !user) return reply(req, { ok: false, reason: "sign_in" }, 401);
    const client = await admin.from("clients").select("id,status").eq("auth_user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (client.error || !client.data?.id || ["denied", "archived", "dormant"].includes(String(client.data.status))) return reply(req, { ok: false, reason: "client_not_allowed" }, 403);
    const clientId = String(client.data.id);
    const body = await readBody(req, 5_000);
    const deps = realDeps(admin);
    if (body?.action === "connect") return reply(req, await connectAccount({ clientId, email: user.email || "" }, deps, config()));
    if (body?.action === "refresh") return reply(req, await refreshAccount({ clientId }, deps, config()));
    if (body?.action === "switch" && typeof body.on === "boolean") return reply(req, await switchCards({ clientId, on: body.on }, deps));
    if (body?.action === "refund" && typeof body.order_id === "string" && (body.amount_minor === null || Number.isSafeInteger(body.amount_minor))) {
      return reply(req, await refundOrder({ clientId, orderId: body.order_id, amountMinor: body.amount_minor as number | null }, deps, config()));
    }
    return reply(req, { ok: false, reason: "request_invalid" }, 400);
  } catch {
    return reply(req, { ok: false, reason: "broken", retry: true }, 500);
  }
});
