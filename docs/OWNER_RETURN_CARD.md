# Owner return card (written 2026-12-04)

Do these in order when back. Nothing here has been applied; every step is gated and needs the owner's go in chat.

## Decisions already made (2026-12-04)
- Reviews section: client-supplied only; the section stays hidden when the client adds none. Nothing is invented.
- Production scheduler: option B (database `pg_cron`), per `docs/PRODUCTION_SCHEDULER_PLAN.md`. Still to be built and approved.
- AI key priority: website copy and change requests first; receptionist later.
- Multi-page: new clients only (builder and planner patches applied together).
- Blocked redesigns: parked owner approve card (draft 16 plus patch 16).

## Status 2026-12-04 (update)
Deploy day 3 is PREPARED in source (migration 303, owner card, multi-page, reviews). Nothing is applied or deployed until the guarded runs listed in `docs/NXQ_RUNTIME_HANDOFF.md` ("DEPLOY DAY 3 PREPARED"). Steps 2, 3, 5 and 6 below are therefore "run the guarded steps", not "write the code".

## Order of work
1. Start a new chat: read `CLAUDE.md` and `docs/NXQ_RUNTIME_HANDOFF.md`, check git against origin.
2. Approve migration 16 (owner redesign rebuild). Claude runs the read-only validation first and reads the dry-run log.
3. Apply the owner card patch, then one site deploy (also ships the F11 and F12 fixes).
4. Run the logo and background proof: `docs/PHASE6_CLICK_CHECKLIST.md`.
5. Approve the multi-page builder and planner patches (guarded function deploy, proof build on a disposable client, plans-page wording last).
6. Reviews and multi-page are written as parked patches: approve them together and run `docs/REVIEWS_MULTIPAGE_PROOF_CHECKLIST.md`.
7. Build and approve the production scheduler (option B).
8. Keys and the production gaps: see `docs/KEYS_AND_LAUNCH_GAPS.md`. Launch items that are the owner's: AI key and email proof, Stripe live mode, storefront provisioning secret, malware scanning for production, remove the temporary no-charge billing button, legal read, sign-off on the clean QA runs.

## Run workflow form (for any guarded staging mutation)
| Field | Value |
|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` (never `main`) |
| Choose validation or explicit runtime mutation | the exact action name Claude gives you |
| Confirmation | `APPLY-NXQ-SUPABASE-STAGING` for a mutation; blank for read-only validation |

Then click Review deployments, nxq-staging, Approve and deploy. That click is always yours.
