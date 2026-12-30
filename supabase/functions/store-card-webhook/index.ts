// store-card-webhook: Stripe tells us what happened in the stores' own accounts (paid, page ran out, refunded, disputed, disconnected). Only messages signed by
// Stripe are read. It has its OWN signing secret: this is the "connected accounts" endpoint, not the one that serves the platform's own billing.
// Switched OFF by default (503). Setup steps: docs/drafts/functions/store-card-payments/README.md.
import { handleStoreEvent } from "../_shared/store-card/core.ts";
import { adminClient, config, realDeps, secret, switchedOn } from "../_shared/store-card/runtime.ts";

const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  if (req.method !== "POST") return respond({ ok: false }, 405);
  if (!switchedOn()) return respond({ ok: false, reason: "off" }, 503);
  try {
    const raw = await req.text();
    if (raw.length > 500_000) return respond({ ok: false }, 413);
    const done = await handleStoreEvent({ raw, signature: req.headers.get("stripe-signature") || "", webhookSecret: secret("STORE_CARD_STRIPE_WEBHOOK_SECRET") }, realDeps(adminClient()), config());
    return respond({ ok: done.status === 200, result: done.result }, done.status);
  } catch {
    return respond({ ok: false }, 500);
  }
});
