-- 327 (talk to add products, monthly cap): promoted from draft 47 on 2026-12-22 (owner chose Option A on the decision card). NOT applied until the guarded staging run.
-- The monthly cap for the smart sorter of "talk to add products".
--
-- Why: clients may use the AI sorter for free, 60 times a calendar month each (owner decision 2026-12-22). When the 60 are used up the page goes on with its simple sorter, so
-- nobody is ever stopped from adding products.
--
-- What it adds: one small table (a client, a month, a number; no words are stored; row security on, no direct grants) and two functions for the server only.
--   nxq_talk_sort_take(client)        takes one use, only for a client whose shop product is active: {"allowed": true, "left": 59}
--   nxq_talk_sort_give_back(client)   gives one back when the AI could not be reached
-- Two requests at the same moment cannot both take the last use: the row is counted up inside one statement.
-- Undo: drop the two functions and the table.

create table if not exists public.client_talk_sorts (
  client_id uuid not null references public.clients(id) on delete cascade,
  month date not null,
  used integer not null default 0 check (used between 0 and 60),
  primary key (client_id, month)
);
alter table public.client_talk_sorts enable row level security;
revoke all on table public.client_talk_sorts from public, anon, authenticated;

create or replace function public.nxq_talk_sort_take(client_uuid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cap constant integer := 60;
  this_month date := date_trunc('month', now() at time zone 'utc')::date;
  now_used integer;
begin
  if client_uuid is null or not public.client_has_product(client_uuid, 'commerce') then
    return jsonb_build_object('allowed', false, 'left', 0);
  end if;
  insert into public.client_talk_sorts as t (client_id, month, used) values (client_uuid, this_month, 1)
  on conflict (client_id, month) do update set used = t.used + 1 where t.used < cap
  returning t.used into now_used;
  if now_used is null then return jsonb_build_object('allowed', false, 'left', 0); end if;
  delete from public.client_talk_sorts where client_id = client_uuid and month < this_month;
  return jsonb_build_object('allowed', true, 'left', cap - now_used);
end;
$$;

create or replace function public.nxq_talk_sort_give_back(client_uuid uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.client_talk_sorts set used = used - 1
  where client_id = client_uuid and month = date_trunc('month', now() at time zone 'utc')::date and used > 0;
$$;

revoke all on function public.nxq_talk_sort_take(uuid) from public, anon, authenticated;
revoke all on function public.nxq_talk_sort_give_back(uuid) from public, anon, authenticated;
grant execute on function public.nxq_talk_sort_take(uuid) to service_role;
grant execute on function public.nxq_talk_sort_give_back(uuid) to service_role;
