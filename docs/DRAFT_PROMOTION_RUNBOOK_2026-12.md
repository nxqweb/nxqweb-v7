# Promoting a parked draft into a real migration: the runbook (written 2026-12-11, DESIGN ONLY)

Nothing here has been done. It is the checklist for the day the owner approves a specific draft, so promotion is mechanical and nothing is missed. Every step that touches `supabase/migrations/**`, a workflow, Supabase or a deploy is gated: it needs the owner's explicit approval for THAT draft in the current chat (`CLAUDE.md`). Rule from `docs/ROLLBACK_AND_EMERGENCY_PLAN.md`: never edit or un-apply an applied migration as a fix; fixes go forward as a new migration.

## The drafts and what each needs

| Draft | Depends on | Extra prerequisite before apply | Notes |
|---|---|---|---|
| `18_owner_release_failed_job_reservations.sql` | nothing parked | none | owner-only function; small |
| `20_shop_locations_and_stock.sql` | existing commerce tables | none; nothing calls it until the later wiring change | tables, client functions, order-path-only functions (service role) |
| `21_booking_confirmed_appointments.sql` | existing booking tables (migrations 188, 283) | the `btree_gist` extension must be offered on the hosted plan (owner look: Database, then Extensions) | needs `create extension`, which the migration runner must be allowed to run |
| `22_booking_public_free_times.sql` | draft 21 applied first | same as 21 | read-only function |
| later: booking changes G1 to G3 | drafts 21 and 22 applied | owner answers B1 and B2 are recorded (A and A) | replaces three applied functions; follow `docs/W4_BOOKING_GATED_CHANGES_DESIGN.md` |
| later: stock wiring | draft 20 applied | owner answers S1 and S2 recorded (A and A), S3 and S4 answered | the live money path; follow `docs/W3_STOCK_WIRING_APPROVAL_PACKAGE.md` and `docs/COMMERCE_TEST_PLAN.md` |

Order: 18 and 20 are independent; 21 before 22; the booking changes after both; the stock wiring after 20 and only when a shop client needs it.

## Steps for one draft (do them in this order)

1. **Approval.** The owner names the draft in chat. Without that, stop.
2. **Number.** Use the next free number after the highest in `supabase/migrations` (305 on 2026-12-11, so 306 for the first). One draft, one migration file named `<number>_<short_name>.sql`.
3. **Move, do not copy.** `git mv` the draft to the migration file and replace the DRAFT header with a normal header (what it does, that it is additive, the owner decision it came from). A copy left in `docs/drafts/migrations/` would be applied a second time by the local harness and fail on duplicate policies.
4. **Move the test.** `git mv` the sidecar test to `scripts/sql/local-full-schema/regression/<number>_<short_name>.test.sql` (same pattern as 283 and 305). It must still end by selecting `DRAFT_TEST_OK`.
5. **Update the control script** for that draft: point `file` at the new migration path and change the `draftOk` pattern to the regression test's name. The control scripts rewrite the file they test; they restore it at the end, but a killed run can leave a planted bug behind in a real migration. Run them only from a clean tree, never interrupt one, and check `git diff --stat` is empty afterwards.
6. **Register it.** Add the file name to `expectedPendingMigrations` in `scripts/preflight-deploy-day.mjs`; move its row in `docs/DEPLOY_DAY_PLAN.md` from "NOT in this deploy" to IN (or a new section) and remove its row from `docs/drafts/migrations/README.md`; add a dated note to the handoff.
7. **Local proof.** Start the local database (`pg_ctlcluster 16 main start`), run `NXQ_LOCAL_PG_OS_USER=postgres node scripts/test-local-full-schema.mjs` (all pass), run that draft's control script (all planted bugs caught), then `npm run test:ci-parity` (74 of 74). Stop the database afterwards.
8. **Commit and push** to the safe branch only. No pull request unless the owner asks.
9. **Staging apply (owner-approved, never while travelling).** Use the manual staging workflow exactly as `CLAUDE.md` describes: Claude may start it only for the approved migration number plus the confirmation phrase; first the read-only validation, read the "Migration dry run" log, and apply only if it lists exactly the approved migration. Give the owner the run link and the form card; the "Review deployments, Approve and deploy" click is theirs alone. Afterwards read the log and report the actual "Applying migration" lines.
10. **After apply, read back.** On staging confirm (read-only) that the new objects exist and that the function grants are what the file says. Hosted projects can give new functions default access to the public roles; the drafts revoke it explicitly, and a read-back is how that is proven rather than assumed. Update `lastAppliedMigration` in the preflight script.

## If something is wrong afterwards

Forward-only: write a new migration that fixes or drops the new objects (all drafts above are additive, so dropping them does not touch existing data). Never edit the applied file, never run ad hoc SQL as a fix. For the two money-path changes (booking changes and stock wiring) the per-store switch or the previous function text from migrations 283, 292, 116 and 115 is the first line of defense; see their design docs.
