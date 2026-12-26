# Keys and launch gaps (written 2026-12-04)

Names only. No values, ever: values go into the Supabase function secrets or GitHub environment secrets by the owner, never into chat, files or logs.
Status of every launch line lives in `docs/NXQ_RUNTIME_HANDOFF.md` ("Canonical launch checklist"); this page is the "what is still between us and plugging keys in" view.

## Part 1: the keys, what each unlocks, and the one test that proves it
| Secret name(s) | Unlocks | Proof after entering it |
|---|---|---|
| `NXQ_AI_MODEL_PROVIDER_URL`, `NXQ_AI_MODEL_PROVIDER_TOKEN`, `NXQ_AI_MODEL_PROVIDER_PROTOCOL`, `NXQ_AI_MODEL_PROVIDER_MODEL`, `NXQ_AI_PROVIDER_ROUTE` | AI-written site copy and smarter change requests (owner priority 1); the receptionist later | One disposable client builds a preview; the owner reads the copy and checks nothing is invented (the claim checker must pass) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NXQ_STRIPE_LIVE_MODE_ENABLED`, `NXQ_BILLING_ENABLED` | Real plan billing and store checkout | Test mode first end to end, then one real small payment on a disposable client, refunded; the webhook must flip billing to active |
| `NXQ_EMAIL_NOTIFICATIONS_ENABLED`, `NXQ_NOTIFICATION_FROM_EMAIL`, `NXQ_NOTIFICATION_ADAPTER_URL`, `NXQ_NOTIFICATION_ADAPTER_TOKEN` | Client and owner emails | One test email arrives in the inbox (not spam) |
| `NXQ_MALWARE_SCAN_ADAPTER_URL`, `NXQ_MALWARE_SCAN_ADAPTER_TOKEN`, `NXQ_MALWARE_SCAN_PROVIDER_KEY` | Production file scanning | Clean test file released, safe test signature file quarantined |
| `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY`, `NETLIFY_ACCESS_TOKEN`, `NETLIFY_GITHUB_INSTALLATION_ID`, `NXQ_AUTOMATION_WORKER_TOKEN` | Storefront provisioning (the dispatcher log names the one that is missing on staging) | Dispatcher storefront lane turns green |
| `NXQ_PUBLIC_TURNSTILE_SITE_KEY`, `NXQ_LEAD_CHALLENGE_TOKEN`, `NXQ_LEAD_CHALLENGE_ENDPOINT` | Spam protection on lead forms | A form submit works and a bot-style submit is refused |

Rule for every row: enter the secret, read the function log, run the proof, record only "passed or failed" in the handoff.

## Part 2: what is NOT a key but still has to happen first
1. **Approve and apply the parked work:** migration 16 with the owner card patch; the multi-page and reviews patches; one site deploy. Then run `docs/PHASE6_CLICK_CHECKLIST.md` and `docs/REVIEWS_MULTIPAGE_PROOF_CHECKLIST.md`.
2. **Production environment:** a production Supabase project, the production scheduler (database `pg_cron`, plan in `docs/PRODUCTION_SCHEDULER_PLAN.md`), production deploy path, domain, production malware scanning. None of it exists yet.
3. **Stripe is more than a key:** the checkout drafts are parked and must be adopted and proven in test mode before live mode is switched on.
4. **AI is more than a key:** the receptionist is parked; AI-written copy needs one proof run before any client sees it.
5. **Clean-up before launch:** remove the temporary "Activate billing (no charge)" button; legal pages read by a qualified person; owner sign-off on the QA runs; a pilot with a few real clients.

## Part 3: order that gets to "only keys left"
1. Part 2 item 1 (approvals, one guarded run each, owner's Approve click).
2. Part 2 item 2 (production environment), built as parked work first, applied only on approval.
3. Part 1 rows in this order: email, malware scanning, AI, Stripe (test mode, then live last).
4. Pilot, QA, go live.
