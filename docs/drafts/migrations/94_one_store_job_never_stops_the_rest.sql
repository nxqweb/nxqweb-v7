-- Draft 94 (2026-12-30, full bug round): "Process next job" on the owner's store page took the oldest waiting store. When that one has no website project yet, or its plan check says no, the whole press failed,
-- and every store behind it waited for good. Now such a store is put back with the reason on its row, and the next one gets its turn.
-- Same name, answer and rights as before; only the server may call it. Going back: run the function as it stands in the migration that made it (claim_next_storefront_provisioning_job).
create or replace function public.claim_next_storefront_provisioning_job(worker_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  job_row public.commerce_storefront_provisioning%rowtype;
  project_uuid uuid;
begin
  if worker_token is null then
    raise exception 'Worker token is required.';
  end if;

  for tries in 1..25 loop
    select * into job_row
    from public.commerce_storefront_provisioning
    where status = 'queued'
      and next_attempt_at <= now()
      and (locked_at is null or locked_at < now() - interval '15 minutes')
    order by requested_at asc, id
    for update skip locked
    limit 1;
    if job_row.id is null then return null; end if;

    project_uuid := coalesce(job_row.project_id, (select p.id from public.projects p where p.client_id = job_row.client_id order by p.created_at desc limit 1));
    if project_uuid is null then
      update public.commerce_storefront_provisioning
      set last_error = 'Waits for this client''s website project.', error_step = 'waiting_for_project', next_attempt_at = now() + interval '6 hours', updated_at = now()
      where id = job_row.id;
      continue;
    end if;

    begin
      update public.commerce_storefront_provisioning
      set status = 'processing',
          project_id = project_uuid,
          attempt_count = attempt_count + 1,
          locked_at = now(),
          lock_token = worker_token,
          started_at = coalesce(started_at, now()),
          updated_at = now()
      where id = job_row.id
      returning * into job_row;
      return to_jsonb(job_row);
    exception when raise_exception then -- the plan, payment or usage check said no: this store waits, the others go on
      update public.commerce_storefront_provisioning
      set last_error = left(sqlerrm, 500), error_step = 'plan_check', next_attempt_at = now() + interval '1 hour', updated_at = now()
      where id = job_row.id;
    end;
  end loop;
  return null;
end;
$$;
revoke all on function public.claim_next_storefront_provisioning_job(uuid) from public, anon, authenticated;
grant execute on function public.claim_next_storefront_provisioning_job(uuid) to service_role;
