# Draft Edge functions (NOT deployed, NOT in `supabase/functions`)

A function here is finished, tested source that is deliberately kept OUT of `supabase/functions`, so it cannot change the function manifest, the CI gate or what `deploy_functions` ships ("deploy ships ALL functions") until the owner approves adopting it.

| Draft | What it does | Needs first |
|---|---|---|
| `generate-store-background/` | The automatic store-background maker: takes the oldest waiting request, asks a picture service, checks and saves the picture in the store's own branding folder, and reports back for the owner's approval. One request per run. Switched OFF until its settings exist. | draft 10 and draft 11 promoted and applied; a provider account, key and spending cap (owner) |
| `create-client-checkout-link/` | Billing model A1: the owner asks for a hosted Stripe checkout link for one client; NXQX creates the customer, links it, creates a subscription checkout session and returns only a Stripe-hosted page. OFF unless two switches are on; test keys only until live mode is allowed. | draft migration 13 applied; Stripe TEST key and webhook secret (owner, by hand); the webhook patch; a guarded deploy |
| `receptionist-call-webhook/` | The NXQX side of the AI receptionist: verifies the provider's signed call events, runs the fail-closed start order (database gate, platform cost cap, disclosure and fixed rules), records the finished call as a lead (and a booking request), settles cost once, sweeps stuck calls. Provider-neutral adapter with a PRETEND provider only. OFF unless its switch is on. | draft migration 14 applied; the owner's decisions (plan section 11); a real provider adapter, account, keys and the provider's own spend limit (owner); lawyer read; a guarded deploy |
| `check-public-form/` | Asked by the booking page, the store checkout and the store request form right before they send: hidden box, bot check (only when its key exists) and the visitor limit. Records what it stopped for the client's Shield tab and hands a good visitor a one-use pass. Never receives names, emails or messages. | draft migration 36 applied; a guarded deploy; later the bot-check key (owner, by hand). Steps in its own README |
| `store-card-payments/` | Three functions with one shared core: a shopper pays by card on Stripe's own page, the client connects their own Stripe and refunds orders, and Stripe's signed messages mark orders paid or refunded. The money goes straight to the client. OFF unless its switch is on; real money needs a second switch. | draft migration 42 applied; the owner's Stripe Connect sign-up, sandbox, secrets and webhook (by hand); a guarded deploy. Steps in its own README |

Tests: `scripts/test-generate-store-background.mjs` (fakes only: no network, no key, no database). It also checks that the function's copy of the prompt builder gives the same text as the app's, and that the function is still only a draft.

## Adopting a draft function (all steps gated; dry-run on 2026-11-24 showed this is exactly what the repo asks for)
1. Apply the migrations it calls (298 and 299, promoted 2026-11-24 and not yet applied; the CI rule "every source RPC call has a captured migration definition" is satisfied now that they are real migrations).
2. Copy the folder to `supabase/functions/<name>/`.
3. Add `entry("<name>", false, "worker-token")` to `scripts/edge-function-manifest.mjs`.
4. Add `[functions.<name>]` with `verify_jwt = false` to `supabase/config.toml`.
5. Flip the "still only a draft" check in its test to "is in the manifest".
6. Run `npm run test:ci-parity`; then the guarded deploy workflow with the owner's phrase and approval.
