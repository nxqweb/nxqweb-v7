# Test-data clean-out: findings and draft plan (2026-12-10)

Status: DRAFT. Nothing has been deleted. The read-only queries in `TEST_DATA_CLEANOUT_QUERIES.md` were run by the owner on the staging project on 2026-12-10; this file records COUNTS ONLY (no names, emails or ids), per the public-repo rule.

## What the queries showed
- Clients: 27 rows. 17 are QA-system "disposable" clients (no login), 9 are named test clients (tier tests, email tests, proof and QA tree-service clients; some have logins), 1 is the real first client (KEEP, never touched). So the draft marking is 26 TEST, 1 KEEP; the owner confirms before anything is removed.
- QA fixture registry: 0 rows. This does NOT prove the disposable clients are gone (they are still in the client list); it means the registry cannot be used to identify test rows, so names plus the owner's confirmation decide.
- Login accounts not tied to a client or owner: 0.
- Background jobs: 342 completed, 146 cancelled, 8 failed, 3 blocked, 3 queued. The 8 failed, 3 blocked and 3 queued must be looked at (which client, what kind) before any scheduler is switched on, so old test work is not run against production.
- Query 3 (per-client data counts) was skipped on purpose: it runs a count per table per client and the project's memory was already high. Run it later for the specific test clients only, in small batches.

## What a removal would take with it (read from the migration files, not yet proven on a database)
- 131 foreign keys point at the client row. In the migration text searched, all but 3 are `on delete cascade`, so deleting a client row should remove its dependent rows automatically; 3 are `on delete set null` (they keep the row and blank the client link). Foreign keys written across several lines may have been missed by this text search.
- The client row points at the login (`auth_user_id`) with `on delete set null`, so deleting a client does NOT remove its login. Test clients that had a login would leave an orphan login behind; query 4 would then list it, and it can be removed through the auth system in a separate step.
- Not known yet: any table with a rule that blocks deletes (an append-only ledger or audit table). That is exactly what a rehearsal would find.

## Draft plan (every step after 1 is gated; nothing runs without the owner's approval of the exact list)
1. DONE: read-only look (this file).
2. Rehearse locally, never on the real project: apply every migration to a throwaway local database, create a fake client with rows in many tables, delete it, and record anything that blocks or leaves rows behind. Safe, local, free.
3. Look at the 14 failed/blocked/queued jobs and decide: cancel, or leave to expire. Needs one more read-only query by the owner (columns first).
4. Draft the exact delete list from the owner's confirmed TEST marking, with a `select` preview that must return exactly 26 rows and none of the KEEP row.
5. Owner backs up/exports first (read the provider's current backup documentation; unverified here), then approves the list.
6. Delete runs through the owner's own SQL editor or the guarded workflow, never by Claude alone. Re-run queries 1, 4 and 5 and confirm only the KEEP client remains and no orphan logins are left.
7. Remove any orphan logins from step 4's query through the auth system.

## Do not
Delete the KEEP client; delete owner accounts; run query 3 across all clients at once; delete anything before the backup.
