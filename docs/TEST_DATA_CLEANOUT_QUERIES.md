# Test-data clean-out: read-only queries (draft, written 2026-12-08)

Owner decision 2026-12-08 (database Option C): the current Supabase project becomes production once paid, so test and QA data is cleaned out BEFORE the first real client.
**This file only LOOKS. Every query below is a single read-only `select`. Nothing here deletes, updates or inserts. Deleting anything is a separate, gated step that needs the owner's explicit approval of a reviewed list.**

How to use: the owner opens the Supabase SQL editor on the project, pastes one query at a time, and reads the result. Do not paste results (they can hold real names or emails) into this public repository or into logs; keep them in the owner's own notes.

## 1. Every client row, newest first (the main list to review)
```sql
select id, business_name, status, created_at,
       (auth_user_id is not null) as has_login
from public.clients
order by created_at desc;
```
Mark each row as KEEP (a real person or business) or TEST (made by us). Only the owner can tell; when unsure, KEEP.

## 2. Rows the QA system itself registered (these are test by definition)
```sql
select fixture_key, fixture_type, status, client_id, created_at, cleaned_at
from public.nxq_qa_fixture_registry
order by created_at desc;
```
Source: `nxq_qa_fixture_registry` (migration 244). Anything still `created`, `running`, `failed` or `cleanup_pending` was never cleaned.

## 3. How much data hangs off each client (so you know what a removal would take with it)
This finds every table in `public` that has a `client_id` column and counts rows per client. It reads only.
```sql
select c.business_name,
       t.table_name,
       (xpath('/row/n/text()',
              query_to_xml(format('select count(*) as n from public.%I where client_id = %L', t.table_name, c.id), false, true, '')))[1]::text::int as row_count
from public.clients c
cross join (
  select table_name
  from information_schema.columns
  where table_schema = 'public' and column_name = 'client_id'
    and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')
) t
order by c.business_name, t.table_name;
```
Ignore rows where `row_count` is 0. If this is slow, run it for one client by adding `where c.id = '<id from query 1>'`.

## 4. Login accounts that are not tied to a client row
```sql
select u.id, u.created_at, u.last_sign_in_at
from auth.users u
left join public.clients c on c.auth_user_id = u.id
left join public.owner_users o on o.auth_user_id = u.id
where c.id is null and o.auth_user_id is null
order by u.created_at desc;
```
These are sign-ups that never finished onboarding (or old test logins). Owner and client accounts are excluded. Do not delete owner accounts.

## 5. Left-over background work
```sql
select status, count(*) from public.automation_jobs group by status order by count(*) desc;
```
Queued or failed jobs from test clients should be looked at before the scheduler goes live, so old test work is not run against production.

## What happens next (all gated; nothing starts without the owner's go)
1. Owner runs queries 1 to 5 and marks KEEP or TEST (in the owner's own notes, not in this repo).
2. Claude drafts the delete list from the owner's TEST list, ordered child tables first, with a `select` preview that must match the TEST list exactly.
3. Owner approves the list. Deletion runs through the guarded staging workflow or the owner's own SQL editor, never by Claude on its own.
4. Re-run queries 1 to 5 and confirm only KEEP rows remain. A backup/export first is strongly advised; read the provider's current backup documentation before relying on any specific feature (unverified here).

Not verified: column lists beyond `clients`, `nxq_qa_fixture_registry`, `owner_users`, `auth.users` and `automation_jobs.status` were not individually checked, which is why query 3 discovers them from the catalog instead of naming them. Run each query in the SQL editor's read-only/preview way once and report any error back before trusting it.
