-- DRAFT 39 (NOT a real migration, NOT applied): "What is one job or customer usually worth?" for the monthly report.
--
-- Why: only store orders carry a real amount, so a business without a store sees counts and no money in its monthly report. The client can type one
-- number (their typical job or customer value); the Reports page then shows a clearly labeled estimate. The number is only ever shown back to that client.
--
-- What it adds: one small table (row security on, no direct grants) and two functions for the signed-in client.
--   get_my_report_settings()                       reads their own number
--   save_my_report_settings(customer_value_cents)  saves it (1.00 to 100,000.00, US dollars in cents); null removes it
-- No existing table, function or report row changes. The estimate is worked out on screen and never stored, so it can always be told apart from real sales.
-- Undo: drop the two functions and the table; reports go back to counts only.

create table if not exists public.client_report_settings (
  client_id uuid primary key references public.clients(id) on delete cascade,
  customer_value_cents integer not null check (customer_value_cents between 100 and 10000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.client_report_settings enable row level security;
revoke all on table public.client_report_settings from public, anon, authenticated;

create or replace function public.get_my_report_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;
  return jsonb_build_object('customer_value_cents', (select s.customer_value_cents from public.client_report_settings s where s.client_id = client_uuid));
end;
$$;

create or replace function public.save_my_report_settings(customer_value_cents_value integer default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid;
begin
  client_uuid := public.current_client_id();
  if client_uuid is null then raise exception 'Client workspace not found.'; end if;

  if customer_value_cents_value is null then
    delete from public.client_report_settings where client_id = client_uuid;
    return public.get_my_report_settings();
  end if;
  if customer_value_cents_value not between 100 and 10000000 then
    raise exception 'The customer value must be from 1 to 100,000 dollars.';
  end if;

  insert into public.client_report_settings (client_id, customer_value_cents)
  values (client_uuid, customer_value_cents_value)
  on conflict (client_id) do update set customer_value_cents = excluded.customer_value_cents, updated_at = now();
  return public.get_my_report_settings();
end;
$$;

revoke all on function public.get_my_report_settings() from public, anon;
revoke all on function public.save_my_report_settings(integer) from public, anon;
grant execute on function public.get_my_report_settings() to authenticated;
grant execute on function public.save_my_report_settings(integer) to authenticated;

comment on table public.client_report_settings is 'What one job or customer is typically worth, typed by the client, for the labeled estimate in their monthly report (own-client functions only).';
