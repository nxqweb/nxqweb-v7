# Test-data clean-out: findings and draft plan (2026-12-10)

Status: DRAFT. Nothing has been deleted. The read-only queries in `TEST_DATA_CLEANOUT_QUERIES.md` were run by the owner on the staging project on 2026-12-10; this file records COUNTS ONLY (no names, emails or ids), per the public-repo rule.

## What the queries showed
- Clients: 27 rows. 17 are QA-system "disposable" clients (no login), 9 are named test clients (tier tests, email tests, proof and QA tree-service clients; some have logins), 1 is the real first client (KEEP, never touched). So the draft marking is 26 TEST, 1 KEEP; the owner confirms before anything is removed.
- QA fixture registry: 0 rows. This does NOT prove the disposable clients are gone (they are still in the client list); it means the registry cannot be used to identify test rows, so names plus the owner's confirmation decide.
- Login accounts not tied to a client or owner: 0.
- Background jobs: 342 completed, 146 cancelled, 8 failed, 3 blocked, 3 queued. The 8 failed, 3 blocked and 3 queued must be looked at (which client, what kind) before any scheduler is switched on, so old test work is not run against production.
- Query 3 (per-client data counts) was skipped on purpose: it runs a count per table per client and the project's memory was already high. Run it later for the specific test clients only, in small batches.

## What a removal would take with it (REHEARSED on a throwaway local database built from every migration; `scripts/rehearse-client-delete.mjs`; not a copy of the real project)
- Delete rules, read from the catalog: 124 foreign keys to the client row cascade, 3 set null (privacy-request records, owner AI messages, QA lifecycle runs). The 3 set-null tables KEEP their rows with the client link blanked, so those rows would need their own cleanup.
- Live test with a simple fake client (a store, a product, a variant): the delete succeeded and no rows were left behind in any table with a client column. The login stayed (the client row only points at it), so it must be removed in a separate step.
- Possible blockers, found in the catalog but NOT yet exercised: 12 places where a table reached by cascade is held by another table with a "restrict" rule (orders and order items against stores; cart items against products and variants; members against member tiers; booking requests against service definitions and staff; behavior events against consent records; founding-grant awards, referral credit and usage credit ledgers; production launch requests against preview requests). If a test client has rows in these, deleting the client in one statement may be refused; the fix is to clear those rows first, in order. The owner's row-count query (below) tells us whether it matters.
- Two delete triggers: one on client files refuses to delete a file record while its storage object still exists (so stored files must be removed first), one queues an SEO refresh for location services.
- Four booking tables carry a client column but no direct foreign key to the client row (they link through the booking workspace). Whether their rows disappear with the client was not tested; check by counting them before and after.
- Not rehearsed: any real data (orders, members, files, bookings), the real Supabase auth and storage, or the real project's settings.

## Row counts for the possible blockers (owner ran the read-only count query, 2026-12-10; counts only)
- Orders: 3 in total, with 3 order items. 2 belong to one test client; **1 belongs to the real client and must be kept** (so the real client's store, products and order are never in a delete).
- File records: 7 in total, all on 4 test clients (none on the real client in this count). Their stored files must be removed through the Storage dashboard or its official API BEFORE the file records go; the safe way to do that is not yet verified.
- Cart items, members, booking requests, behavior events, grant awards, referral and usage credit ledgers, production launch requests and location services: all 0.
- So the only blockers that matter for the 26 test clients are 2 orders (clear order items, then orders, before the client) and 7 stored files (remove from Storage first). Everything else cascades.

## Draft plan (every step after 1 is gated; nothing runs without the owner's approval of the exact list)
1. DONE: read-only look (this file).
2. DONE (basic): local rehearsal with a simple client, see above. NEXT: extend it with orders, members, bookings and files if the owner's row-count query shows test clients have them.
3. The 14 failed/blocked/queued jobs were listed by the owner: 13 belong to test clients and go away with them; 1 queued setup job belongs to the real client and MUST be kept and excluded from any job cleanup. One failed privacy-request job (on a test client) is worth a look at its error.
4. DONE (draft, not run, not approved): `docs/drafts/cleanout/test_client_cleanout.sql`. One transaction that checks itself (exactly 26 targets, the client to keep exists and is not a target, no stored files left), prints what it would remove, deletes in order (order items, orders, file records, clients), prints the result, and ends in ROLLBACK. Rehearsed on fake data with `REHEARSE_CLEANOUT=1 node scripts/rehearse-client-delete.mjs`: the unfilled placeholder is refused, a leftover stored file is refused, a wrong target count is refused, and the dry run removes 26, keeps 1 and leaves the kept client's job intact. It has NOT been run on the real project.
5. Owner backs up/exports first (read the provider's current backup documentation; unverified here), then approves the list.
6. Delete runs through the owner's own SQL editor or the guarded workflow, never by Claude alone. Re-run queries 1, 4 and 5 and confirm only the KEEP client remains and no orphan logins are left.
7. Remove any orphan logins from step 4's query through the auth system.

## Do not
Delete the KEEP client; delete owner accounts; run query 3 across all clients at once; delete anything before the backup.
