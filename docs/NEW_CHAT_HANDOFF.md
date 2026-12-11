# NXQX-Web: new-chat handoff (rewritten 2026-12-11; upload this file to the new chat)

**First message to paste into the new chat:** "Read CLAUDE.md and docs/NEW_CHAT_HANDOFF.md in the nxqweb-v7 repo, check git against origin, then continue exactly where the handoff says. Talk Gen-Z, be nice, be honest, be smart, be helpful."

## 0. Do this first (every session)
1. `git fetch`, then compare `git rev-parse HEAD` with `git ls-remote origin refs/heads/safe/checkpoint-autonomy-wave35-sales`. Branch: `safe/checkpoint-autonomy-wave35-sales`. Never work on `main`. The last code commit before this handoff was `86772aa1`; the handoff commit is the one that contains this file.
2. Read `CLAUDE.md` (standing rules), the "START HERE" block at the top of `docs/NXQ_RUNTIME_HANDOFF.md`, and the dated notes at the very end of that file (2026-12-10 and 2026-12-11).
3. Netlify builds are OFF and stay OFF. Never click "Activate builds".
4. Before every push run `npm run test:ci-parity` (must say "All 74 CI commands passed"). Local Postgres 16 for tests: `pg_ctlcluster 16 main start`, then `NXQ_LOCAL_PG_OS_USER=postgres node scripts/test-local-full-schema.mjs` (80/80 at this handoff); stop it afterwards.

## 1. Who and how
The owner wants a worldwide, premium, multilingual website product (local businesses and creators first): commerce with per-place stock, booking with no double booking, menu supplies, memberships, portal tabs, an AI receptionist (answers the phone from what the business wrote, takes a message, hands off to a person), and trust and safety scanning. Owner preferences: talk Gen-Z, be nice, honest, smart, helpful; admit your own mistakes; offer decisions as labeled options (Option A / B / C or AskUserQuestion). The owner often says "whatever you recommend", which settles DESIGN choices only, never gated actions.

## 2. Hard stop-and-ask gates (CLAUDE.md; ask before touching any of these)
`.github/workflows/**`; `supabase/migrations/**` and any migration apply; external services (Supabase, Netlify, GitHub App, DNS, Stripe, notification/malware/AI providers, any third party); secrets or credentials (never place a value in chat, source, logs or workflow inputs); deployments and anything production-facing; payments, billing, payouts; destructive actions (force-push, history rewrite, `git reset --hard`, deleting things of unclear purpose); material compatibility risk. A real product decision is also stop-and-ask.
Workflow dispatch rule: Claude may start `manual-supabase-stage.yml` only for an action the owner approved in the current chat. For migrations: run read-only `validate_foundation` first, read the "Migration dry run" log, apply only if it lists exactly the approved migrations. The owner's "Review deployments, nxq-staging, Approve and deploy" click is theirs alone. Always give the owner the form card: "Use workflow from" = `safe/checkpoint-autonomy-wave35-sales`, action name, confirmation box (`APPLY-NXQ-SUPABASE-STAGING` for a mutation, blank for read-only), plus the run link and the Approve click path.
Public repo rule: no personal identifiers, no secret values (token expiry as a MONTH only), no new money or pricing detail, no step-by-step of unfixed weaknesses, never rewrite history, never change visibility. Never create a pull request unless asked. Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: <the session link>`.
Control runs (planted-bug scripts `scripts/control-*.mjs`) mutate the file they test: never interrupt one, keep a safety copy and compare afterwards, and do not commit while one runs.

## 3. Where things stand (2026-12-11)
- **Live on staging:** all 45 Edge functions (run #316) and migrations through 309 (306-309 applied 2026-12-11, run #319, log read, green; read-back done: run #320 green, 10/10 tables, 24/24 functions, 1/1 no-overlap rule; function grants read back: 24/24 OK; table grants not read back). Hidden screens stay off.
- **Promoted locally to real migration files, NOT applied anywhere:**
  - `306_ai_receptionist.sql` (was draft 14)
  - `307_shop_locations_and_stock.sql` (was draft 20)
  - `308_booking_confirmed_appointments.sql` (was draft 21; needs the `btree_gist` extension on the hosted database, still unverified)
  - `309_booking_public_free_times.sql` (was draft 22)
  Tests live in `scripts/sql/local-full-schema/regression/`. Planted-bug controls: 25 (306 webhook/SQL checks), 52 (307), 25 (308), 24 (309), all caught on the promoted files.
- **FIRST READ-ONLY CHECK DONE:** run #317 (`validate_foundation`, run id 48729258912, from commit `44e1e3e1`) went green after the owner's Approve click. Its "Migration dry run" lists exactly 306, 307, 308, 309 and nothing else. NOTHING is applied. The apply is a separate step that needs the owner to say "apply 306 to 309" in chat and (for a mutation) the confirmation phrase, then the owner's own Approve click. A harmless red banner "problem approving one of the gates" appeared once on the run page; the approval had gone through.
- **Parked draft 23** (`docs/drafts/migrations/23_shop_places_setup.sql`, sidecar test, `scripts/control-draft-shop-places.mjs`, 20 planted bugs all caught): lets a shop add and edit its own places, spots and low-stock marks (307 has no such function; found 2026-12-11). Kept as a DRAFT on purpose so the apply of 306 to 309 lists exactly four. After they are applied, promote it as 310 (needs approval) and add the form to the "My places" screen.
- **Hidden screens built (source only; each behind a switch set to off; nothing deployed):**
  1. Client "My calls" `/client/receptionist` (switch `src/lib/receptionistConfig.ts`, null until 306 is applied) and owner page `/owner/receptionist` (owner-guarded, not linked).
  2. Public booking page hides taken times when `publicFreeTimesOn` in `src/lib/bookingConfig.ts` is true (after 309).
  3. Business booking page gets "Confirm this time", a confirmed list and cancel when `ownerAppointmentsOn` is true (after 308); a confirmed request cannot be declined until its appointment is cancelled.
  4. Client "My places" stock page `/client/commerce/places` (switch `src/lib/locationStockConfig.ts`, null until 307 is applied).
  Tests: `scripts/test-receptionist-portal.mjs`, `test-booking-free-times.mjs`, `test-booking-appointments.mjs`, `test-location-stock.mjs` (all in `scripts/run-store-tests.mjs`). Browser check with fake data: no sideways scroll at 390 px, no unnamed controls, no console errors, light and dark.
- **Receptionist reality:** the database side and a webhook DRAFT with a pretend provider exist (`docs/drafts/functions/receptionist-call-webhook/`). Still missing for a real phone: a phone vendor account and number (owner's money and choice), the real vendor adapter (written only after the owner picks; direction chosen: neutral adapter now, then an all-in-one voice vendor in TEST mode), real test calls, a lawyer read of the disclosure and recording wording, function adoption and a guarded deploy, the plan decisions in `docs/AI_RECEPTIONIST_PLAN.md` section 11. Full gap list: `docs/LAUNCH_GAPS_RECEPTIONIST_AND_SITES_2026-12.md`.
- **Known gaps:** the booking request form still accepts an already-taken time and declining a request does not cancel its appointment (the gated change in `docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`); a sale does not take stock from a place yet (separate gated change, only when a shop needs it); no return-to-stock screen on the orders page yet; F15 failed-build token reservation (owner-only release function is parked draft 18).
- **Canonical launch checklist:** in `docs/NXQ_RUNTIME_HANDOFF.md` ("Canonical launch checklist"). No row changed state on 2026-12-11 (nothing applied or deployed). Do not invent a percentage.

## 4. Owner decisions in force
D5 heavy effects later; D6 property waits for demand; D7 US first then Spanish-speaking regions; D8 booking is approval-first (instant booking later); D9 menu display only for now. B1: the request list reads "confirmed" from the appointments table. B2: declining or cancelling a request auto-cancels its confirmed appointment (a later gated change). S1: per-place counts are the truth and product counts become their sum (trigger, later). S2: a refund never restocks automatically; the owner uses an explicit "return to stock" action. Open: B3 appointment retention (my pick: wait for the lawyer, question 45); B4 owner checks `btree_gist` in the Supabase dashboard (Database, Extensions); S3 use the single active place without asking (my pick: yes); S4 promote stock wiring only when a shop client needs it; taste questions T1, T2 in `docs/OWNER_DECISIONS_2026-12.md`. Other standing decisions: the test-data clean-out waits for a paid plan with backups; key rotation goes last; the lawyer review comes after Stripe is live and before the first paying client; the network allowlist stays as is; git history is left as is.

## 5. Next three safe tasks
1. Wait for the owner. When they say "apply 306 to 309" (and have looked at `btree_gist`): give the form card for `apply_migrations` with the confirmation phrase, start the run only if they approved it in chat, give the run link, then READ the log ("Applying migration ..." lines) and read back on staging (new objects exist, function grants match the files). Also update `scripts/preflight-deploy-day.mjs` `expectedPendingMigrations` back to empty and note the apply in the handoff.
2. After that apply: promote draft 23 as 310 (owner approval), add the places form to the "My places" screen, and run its guarded apply the same way.
3. Receptionist next steps that need the owner: plan section 11 answers, vendor choice in TEST mode; then write the real adapter from the vendor's current docs.

## 6. Owner-only items (do not do these for them)
The `btree_gist` look; the Approve click on every workflow run; the paid plan, then a backup, then the test-data clean-out queries; the phone vendor, Stripe and AI provider accounts and keys; key rotation (last); the lawyer review; borrowing a phone for the story-scroll test.

## 7. End of every task
Report: exact files changed, checks and their exact results, commit SHA and push result, real uncertainties, checklist movement only if a row truly changed. At the end of a chat: point to the canonical launch checklist, give a short done/left checklist, and offer real decisions as labeled options.
