-- 356 (promoted from draft 85, owner yes 2026-12-27; NOT applied until the guarded staging run)
-- Two owner saves always failed on the hosted database: "Ask the client to look first" (/owner/exceptions) and the payment links (/owner/billing).
-- Why: every request that comes in through the website is refused when it changes rows without saying which ones ("UPDATE requires a WHERE clause"). Both settings tables hold exactly
-- one row, and both saves left the WHERE out. The database a test runs on did not have that rule, so the tests were green.
-- What changes: one WHERE in each of the two functions, nothing else. Same names, same answers, same rights. No table, no row and no setting changes when this runs.
-- scripts/test-changes-name-their-rows.mjs now finds this mistake in every migration, and the full-schema test finds it in every function the database really holds.

create or replace function public.owner_site_looks(new_settings jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if new_settings is not null then
    if jsonb_typeof(new_settings->'ask_first') is distinct from 'boolean' or coalesce(new_settings->>'days', '') !~ '^([1-9]|1[0-4])$' then raise exception 'Choose on or off, and 1 to 14 days.'; end if;
    update public.site_look_settings set ask_first = (new_settings->>'ask_first')::boolean, days = (new_settings->>'days')::integer, updated_at = now() where only_row;
  end if;
  return (select jsonb_build_object('ask_first', s.ask_first, 'days', s.days, 'waiting', coalesce((
    select jsonb_agg(public.nxq_look_json(l) || jsonb_build_object('business_name', c.business_name) order by l.goes_online_at)
      from public.site_looks l join public.website_automation_runs r on r.id = l.run_id and r.status = 'client_review' join public.clients c on c.id = l.client_id where coalesce(l.decision, 'changes') = 'changes'), '[]'::jsonb))
    from public.site_look_settings s);
end;
$$;

create or replace function public.owner_plan_payment_settings(new_settings jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;
  if new_settings is not null then
    update public.plan_payment_settings set
      starter_url = nullif(btrim(new_settings->>'starter_url'), ''), growth_url = nullif(btrim(new_settings->>'growth_url'), ''),
      intelligence_url = nullif(btrim(new_settings->>'intelligence_url'), ''), pay_note = nullif(btrim(new_settings->>'pay_note'), ''), updated_at = now()
      where singleton;
  end if;
  return (select jsonb_build_object('starter_url', starter_url, 'growth_url', growth_url, 'intelligence_url', intelligence_url, 'pay_note', pay_note) from public.plan_payment_settings);
exception when check_violation then
  raise exception 'Use a Stripe payment link that starts with https://buy.stripe.com/, and a note of at most 400 characters without < or >.';
end;
$$;

revoke all on function public.owner_site_looks(jsonb), public.owner_plan_payment_settings(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.owner_site_looks(jsonb), public.owner_plan_payment_settings(jsonb) to authenticated;
