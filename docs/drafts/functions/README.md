# Draft Edge functions (NOT deployed, NOT in `supabase/functions`)

A function here is finished, tested source that is deliberately kept OUT of `supabase/functions`, so it cannot change the function manifest, the CI gate or what `deploy_functions` ships ("deploy ships ALL functions") until the owner approves adopting it.

| Draft | What it does | Needs first |
|---|---|---|
| `generate-store-background/` | The automatic store-background maker: takes the oldest waiting request, asks a picture service, checks and saves the picture in the store's own branding folder, and reports back for the owner's approval. One request per run. Switched OFF until its settings exist. | draft 10 and draft 11 promoted and applied; a provider account, key and spending cap (owner) |
| `create-client-checkout-link/` | Billing model A1: the owner asks for a hosted Stripe checkout link for one client; Terium creates the customer, links it, creates a subscription checkout session and returns only a Stripe-hosted page. OFF unless two switches are on; test keys only until live mode is allowed. | draft migration 13 applied; Stripe TEST key and webhook secret (owner, by hand); the webhook patch; a guarded deploy |
| `receptionist-call-webhook/` | The Terium side of the AI receptionist: verifies the provider's signed call events, runs the fail-closed start order (database gate, platform cost cap, disclosure and fixed rules), records the finished call as a lead (and a booking request), settles cost once, sweeps stuck calls. Provider-neutral adapter with a PRETEND provider only. OFF unless its switch is on. | draft migration 14 applied; the owner's decisions (plan section 11); a real provider adapter, account, keys and the provider's own spend limit (owner); lawyer read; a guarded deploy |
| `calendar-connect/` | A client connects the calendar they already use (Google, Apple, Outlook), by private link or by signing in at Google; only busy times are kept. OFF unless its switch is on. | drafts 60 and 84 |
| `answer-portal-help/` | AI answers in the client's Help window, only when the prepared list has no sure answer. Reads states of the client's own account, changes nothing, checked replies, limits, money held first. OFF unless its switch is on. | an AI key, a functions deploy, a publish; no database change |
| `check-any-website/` | The free website check on the public site: opens one front page, answers with plain facts, saves nothing. Limits per visitor, per website and per day. | draft 91, a functions deploy, a publish; no keys |
| `check-public-form/` | Asked by the booking page, the store checkout and the store request form right before they send: hidden box, bot check (only when its key exists) and the visitor limit. Records what it stopped for the client's Shield tab and hands a good visitor a one-use pass. Never receives names, emails or messages. | migration 323 applied; a guarded deploy; later the bot-check key (owner, by hand). Steps in its own README |
| `google-business/` | A client connects their own Google Business Profile, compares it with their confirmed details and sends the ones they approve; optional autopilot. Never sends the name, address or category. OFF unless its switch is on. | drafts 44 and 45 applied; Google's approval, a Google Cloud project and its settings (owner, by hand); a guarded deploy. Steps in its own README |
| `design-client-site/` | The AI designer: a signed-in, paying client describes their website, answers up to three questions, picks one of three ideas, Claude draws that home page from zero in a sealed room with a hard dollar limit, and there are three change rounds. Every AI call and every drawing is held against the client's monthly allowance first. OFF unless its switch is on; never tried on the real AI. | drafts 54 and 62 applied; the AI settings (owner, by hand); a guarded deploy. Steps in its own README |

Adopted: the three card payment functions moved to `supabase/functions/store-card-*` on 2026-12-22 (UTC), switched off. `store-card-payments/` here keeps only their setup guide. `sort-spoken-products` (the smart sorter behind "talk to add products") moved to `supabase/functions/sort-spoken-products` on 2026-12-23 (UTC), switched off; its folder here keeps only the setup guide.

Tests: `scripts/test-generate-store-background.mjs` (fakes only: no network, no key, no database). It also checks that the function's copy of the prompt builder gives the same text as the app's, and that the function is still only a draft.

## Adopting a draft function (all steps gated; dry-run on 2026-11-24 showed this is exactly what the repo asks for)
1. Apply the migrations it calls (298 and 299, promoted 2026-11-24 and not yet applied; the CI rule "every source RPC call has a captured migration definition" is satisfied now that they are real migrations).
2. Copy the folder to `supabase/functions/<name>/`.
3. Add `entry("<name>", false, "worker-token")` to `scripts/edge-function-manifest.mjs`.
4. Add `[functions.<name>]` with `verify_jwt = false` to `supabase/config.toml`.
5. Flip the "still only a draft" check in its test to "is in the manifest".
6. Run `npm run test:ci-parity`; then the guarded deploy workflow with the owner's phrase and approval.
