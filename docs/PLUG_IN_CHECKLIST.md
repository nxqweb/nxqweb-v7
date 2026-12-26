# Plug-in checklist: Claude (AI), Stripe test mode, email, scanner (written 2026-11-13)

Goal (owner, 2026-11-13): when the keys exist, plugging them in is the ONLY step left. Secret NAMES only; values never go in chat, code, logs, screenshots or workflow boxes.
The owner types each value by hand into Supabase (Project settings -> Edge Functions -> Secrets) unless a line says GitHub. Every key's expiry month goes in `docs/EXPIRING_TOKENS.md`
(the exact day in the password manager); rotation is also covered by the 2027 reminder. Deep detail: `docs/STRIPE_AND_AI_PLUG_IN_DAY.md`, `docs/STRIPE_TEST_MODE_WALKTHROUGH.md`,
`docs/EMAIL_NOTIFICATIONS.md`, `docs/MALWARE_PROVIDER_SCANII_PLAN.md`.

## GO-LIVE ORDER (refreshed 2026-12-07; owner is moving every service to a paid plan before real clients)
Do these in order. Claude does everything marked "Claude" and stops at every owner click. Nothing here needs a secret in chat.
| # | Who | Step |
|---|---|---|
| 1 | Owner | Move to paid plans: hosting (Netlify), database (Supabase), email (Resend, plus a verified sending domain so mail reaches clients and not only the account owner), the AI provider (billing on, with a monthly cap), and the payment provider (account fully activated). Tell Claude when each is done. |
| 2 | Claude | Run the read-only `validate_foundation`, read the log, run `node scripts/preflight-deploy-day.mjs`, and report what is pending. Nothing else changes. |
| 3 | Owner | ONE batched function deploy (it carries the website-style choice and every parked builder fix). Fill the form from the card below, then click Review deployments -> nxq-staging -> Approve and deploy. Claude reads the log and reports the real lines. |
| 4 | Owner + Claude | ONE portal site deploy (the style picker and other portal changes). Claude tells you before the push; you turn builds on, wait for green, Publish deploy, then lock builds again. |
| 5 | Owner | AI key: enter the four AI secrets in section 1, then run the proof from the card below. Claude reads the output. |
| 6 | Owner | Payment key: TEST mode first (section 2), prove it, then live mode only with a separate written approval. |
| 7 | Owner + Claude | Three test websites built with the real AI, judged against the owner's own site. Then two or three friendly pilot creators. |
| 8 | Claude | Remove the temporary "Activate billing (no charge)" button right before the first paying client. |
| 9 | Owner | Key rotation LAST, values only in the password manager. |

**Owner form card (Run workflow form on `manual-supabase-stage.yml`):**
| Field | Batched function deploy (step 3) | AI proof (step 5) | Read-only check (step 2) |
|---|---|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` | `safe/checkpoint-autonomy-wave35-sales` | `safe/checkpoint-autonomy-wave35-sales` |
| Choose validation or explicit runtime mutation | `deploy_functions` | `prove_business_build_plan_ai` | `validate_foundation` |
| Confirmation box | `APPLY-NXQ-SUPABASE-STAGING` | `APPLY-NXQ-SUPABASE-STAGING` | blank |
Claude can start the run itself once you approve in chat; the Approve click is always yours.

## Before any key (owner, once)
- Migrations 288 to 293 applied and the functions deployed (`deploy_functions`), the evidence suite refreshed. Claude lists what is pending in `docs/NXQ_RUNTIME_HANDOFF.md`.

## 1. Claude as the AI provider (two readiness checks: build-plan enrichment and the change classifier)
Needs migration 293 (the build-plan check only counted the OpenAI protocol names before it).
| Edge secret | Value to enter |
|---|---|
| `NXQ_AI_MODEL_PROVIDER_URL` | `https://api.anthropic.com/v1/messages` |
| `NXQ_AI_MODEL_PROVIDER_TOKEN` | the Anthropic API key (console key, only you see it) |
| `NXQ_AI_MODEL_PROVIDER_MODEL` | a model name copied from the Anthropic console (a Sonnet-class model is the sensible first choice for build plans) |
| `NXQ_AI_MODEL_PROVIDER_PROTOCOL` | `anthropic_messages` |
Then: owner runs `prove_business_build_plan_ai` (typed phrase, Approve); Claude reads the log. Expected: a real structured build plan, and "AI build-plan enrichment" moves toward ready once a real
enrichment is seen by the build worker. The change classifier proves itself the first time a client change request is classified (it has no protocol test). Not proven until a real key is used:
the exact request shape against Anthropic's live API (it is covered by offline tests only).

## 2. Stripe, TEST mode first (the code listens to Stripe; it does not create subscriptions)
| Where | Name | Value |
|---|---|---|
| Edge secret | `STRIPE_SECRET_KEY` | the TEST secret key (`sk_test_...`) |
| Edge secret | `STRIPE_WEBHOOK_SECRET` | the `whsec_...` for the endpoint you create in Stripe pointing at `ingest-stripe-webhook` |
| Edge secret | `NXQ_BILLING_ENABLED` | `true` in STAGING only, after a test customer is linked on `/owner/billing` |
| Edge secret | `NXQ_STRIPE_LIVE_MODE_ENABLED` | stays `false` |
| Edge secret | `NXQ_REFERRAL_CREDITS_ENABLED` | stays off until the referral proof (draft migration 290 is the credit lock) |
You create the test subscription by hand in Stripe and link the customer; payments, refunds, disputes and (later) referral credits are handled and tested against a pretend Stripe.
Roll back any time by setting `NXQ_BILLING_ENABLED` to `false`.

## 3. Email (Resend) for the notification dispatcher
ALREADY SET UP ON STAGING (checked 2026-11-16): the Resend account, `NXQ_RESEND_API_KEY` and `NXQ_NOTIFICATION_FROM_EMAIL` were saved in October and a real email was delivered on 2026-10-06. The readiness check only wants a successful send within the last 30 days, so what is left is one fresh test email, not a new key. A verified sender domain is only needed before emailing real clients.
| Edge secret | Value |
|---|---|
| `NXQ_RESEND_API_KEY` | the Resend key |
| `NXQ_NOTIFICATION_FROM_EMAIL` | a From address on a domain verified in Resend |
| `NXQ_EMAIL_NOTIFICATIONS_ENABLED` | `true` |
Adapter token and URL secrets (`NXQ_NOTIFICATION_ADAPTER_TOKEN`, `NXQ_NOTIFICATION_ADAPTER_URL`) are internal; check them with the provider-readiness validation before the first send.

## 4. File scanner (Scanii)
ALREADY SET UP ON STAGING (checked 2026-11-16): Scanii was proven on 2026-10-05 (infected test file quarantined) and 2026-10-06 (clean file released). The readiness check wants a clean scan within the last 30 days, so what is left is one fresh harmless upload through a billing-active, non-QA test client's Files page, not a new account. Mind the free trial's limited scan count.
| Edge secret | Value |
|---|---|
| `NXQ_SCANII_API_KEY`, `NXQ_SCANII_API_SECRET` | from the Scanii account |
| `NXQ_SCANII_REGION` | optional, default `us1` |
Then one clean test upload on staging.

## What Claude does on plug-in day
Reads each run log, reports what the proof actually showed (not just a green check), and updates the handoff and the readiness checklist. Claude never sees a key value.
