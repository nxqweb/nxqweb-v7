-- DRAFT, NOT RUN, NOT APPROVED (2026-12-11). Removes the 26 test clients from the staging project and nothing else.
-- Owner steps BEFORE running it (see docs/TEST_DATA_CLEANOUT_PLAN_DRAFT.md): (1) back up or export; (2) remove the stored files of the test clients in the Storage dashboard (the 7 file records can only go after their stored files are gone);
-- (3) replace the placeholder below with the id of the one client to KEEP (the real client; query 1 of docs/TEST_DATA_CLEANOUT_QUERIES.md shows it). The placeholder is not a valid id, so the script fails until you do.
-- It runs as ONE transaction, checks itself first, prints what it would do, and ends with ROLLBACK. Run it once as is and read the output. Only after you approve that output, change the last line to COMMIT and run it again.
-- It does not touch logins: test clients that had a login leave an orphan login, removed afterwards from Authentication > Users (query 4 of the queries file lists them; owner accounts are excluded from that list).
begin;

create temp table cleanout_keep (id uuid primary key) on commit drop;
insert into cleanout_keep values ('<REAL_CLIENT_ID>'::uuid);

create temp table cleanout_targets (id uuid primary key) on commit drop;
insert into cleanout_targets
select id from public.clients
where (business_name like 'NXQ QA Disposable QA-%'
    or business_name in ('Proof Test Plumbing', 'Tier Test Starter', 'Tier Test Growth', 'Tier Test Intelligence', 'Tier Test Enterprise',
                         'Email Test Tree Service', 'Email Test Tree Service 2', 'NXQ QA Tree Service 01', 'NXQ QA Tree Service 02'))
  and id not in (select id from cleanout_keep);

-- Self-checks: any failure stops the script and changes nothing.
do $$
declare n integer; k integer;
begin
  select count(*) into n from cleanout_targets;
  if n <> 26 then raise exception 'Expected exactly 26 test clients, found %. Nothing was changed.', n; end if;
  select count(*) into k from public.clients where id in (select id from cleanout_keep);
  if k <> 1 then raise exception 'The client to keep was not found. Nothing was changed.'; end if;
  if exists (select 1 from cleanout_targets t join cleanout_keep c on c.id = t.id) then raise exception 'The client to keep is in the delete list. Nothing was changed.'; end if;
  if exists (select 1 from public.client_files f join storage.objects o on o.bucket_id = f.bucket_id and o.name = f.storage_path where f.client_id in (select id from cleanout_targets)) then
    raise exception 'Some test clients still have stored files. Remove them in the Storage dashboard first. Nothing was changed.';
  end if;
end $$;

-- What would be removed (read this before approving).
select 'clients to remove' as what, count(*) as n from cleanout_targets
union all select 'orders', count(*) from public.commerce_orders where client_id in (select id from cleanout_targets)
union all select 'order items', count(*) from public.commerce_order_items where client_id in (select id from cleanout_targets)
union all select 'file records', count(*) from public.client_files where client_id in (select id from cleanout_targets)
union all select 'background jobs', count(*) from public.automation_jobs where client_id in (select id from cleanout_targets)
union all select 'jobs of the client to keep (must stay)', count(*) from public.automation_jobs where client_id in (select id from cleanout_keep);

-- Order matters: items, then orders, then file records, then the clients (everything else follows by cascade).
delete from public.commerce_order_items where client_id in (select id from cleanout_targets);
delete from public.commerce_orders where client_id in (select id from cleanout_targets);
delete from public.client_files where client_id in (select id from cleanout_targets);
-- Rows that survive a client delete with the link blanked (kept as is on purpose: privacy-request records may need to be retained; ask the lawyer before removing them):
--   public.data_subject_requests, public.owner_ai_messages (related_client_id), public.qa_lifecycle_runs. Leave them unless the owner decides otherwise.
delete from public.clients where id in (select id from cleanout_targets);

-- After: only the client to keep remains, and its jobs are intact.
select 'clients left in total' as what, count(*) as n from public.clients
union all select 'of which the client to keep', count(*) from public.clients where id in (select id from cleanout_keep)
union all select 'jobs of the client to keep (same as before)', count(*) from public.automation_jobs where client_id in (select id from cleanout_keep);

rollback; -- owner: change this word to COMMIT only after approving the output above, then run again.
