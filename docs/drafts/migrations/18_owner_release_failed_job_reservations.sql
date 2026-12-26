-- DRAFT 18 (2026-12-06, NOT applied, NOT in supabase/migrations): lets the OWNER release the usage reservations of ONE failed automation job (audit finding F15).
-- Today every attempt of a metered job (for example prepare_build_plan reserves 10000 AI tokens) books its reservation BEFORE the work starts, and a failed attempt keeps it.
-- A Starter client has 25000 AI tokens a month, so two failed attempts block the third and the client's own build ends "denied by usage limit" until someone fixes the rows by hand.
-- One owner-only function, no table or column change, no change to any existing function, no automatic refund:
--   owner_release_failed_job_reservations(job, note)   for a job whose status is 'failed', marks that job's still-'reserved' rows as 'released':
--                                                      the client resource rows (keys job:<id>:attempt:<n>:<resource>) and the economic row (key job:<id>:attempt:<n>)
--                                                      and writes an audit row. 'consumed' and 'reconciled' rows are never touched; running/queued/completed jobs are refused.
-- Why owner-only and not automatic: a job can fail AFTER the provider already did (and billed) the work, so whether a failure earns a refund is a cost-guard rule for the owner to decide.
-- This function only replaces the by-hand SQL the owner ran on 2026-12-05, with a record of who released what and why.
create or replace function public.owner_release_failed_job_reservations(target_job_id uuid, target_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  job_row public.automation_jobs%rowtype;
  note_value text := nullif(btrim(coalesce(target_note, '')), '');
  key_prefix text;
  resource_released integer := 0;
  economic_released integer := 0;
begin
  if auth.role() <> 'authenticated'
     or not exists (select 1 from public.owner_users ou where ou.auth_user_id = auth.uid()) then
    raise exception 'Authenticated owner access required.';
  end if;
  if note_value is not null and length(note_value) > 1000 then raise exception 'The note is too long.'; end if;
  select * into job_row from public.automation_jobs where id = target_job_id for update;
  if not found then raise exception 'That job was not found.'; end if;
  if job_row.status <> 'failed' then raise exception 'Only a failed job can have its reservations released.'; end if;
  if job_row.client_id is null then raise exception 'That job has no client.'; end if;
  key_prefix := 'job:' || job_row.id::text || ':attempt:';

  update public.nxq_client_resource_reservations
     set status = 'released', released_at = now(), updated_at = now()
   where client_id = job_row.client_id
     and status = 'reserved'
     and left(idempotency_key, length(key_prefix)) = key_prefix;
  get diagnostics resource_released = row_count;

  update public.nxq_economic_usage_reservations
     set status = 'released', released_at = now(), updated_at = now()
   where client_id = job_row.client_id
     and status = 'reserved'
     and left(idempotency_key, length(key_prefix)) = key_prefix;
  get diagnostics economic_released = row_count;

  insert into public.automation_audit_log (client_id, project_id, event_type, actor_type, details)
  values (job_row.client_id, job_row.project_id, 'owner_released_failed_job_reservations', 'owner', jsonb_build_object(
    'job_id', job_row.id, 'job_type', job_row.job_type, 'resource_rows_released', resource_released,
    'economic_rows_released', economic_released, 'owner_note', note_value, 'provider_action_performed', false, 'server_authoritative', true
  ));
  return jsonb_build_object('ok', true, 'job_id', job_row.id, 'resource_rows_released', resource_released, 'economic_rows_released', economic_released);
end;
$$;

revoke all on function public.owner_release_failed_job_reservations(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.owner_release_failed_job_reservations(uuid, text) to authenticated;
