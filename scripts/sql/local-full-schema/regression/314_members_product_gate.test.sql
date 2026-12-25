-- Regression test for migration 314 (Membership as its own product; promoted from draft 27). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
-- These made-up clients have a store: draft 66 (parts of one site) only opens a store for a client who has the Store product.
create function pg_temp.has_a_store() returns trigger language plpgsql as $has$ begin insert into public.client_products (client_id, product_family_slug) values (new.id, 'commerce') on conflict do nothing; return new; end $has$;
create trigger zz_test_has_a_store after insert on public.clients for each row execute function pg_temp.has_a_store();
select set_config('request.jwt.claim.role', 'service_role', true);

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000027a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-a@synthetic.invalid','',now(),'{}','{"business_name":"Gate Club A","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000027a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-b@synthetic.invalid','',now(),'{}','{"business_name":"Gate Club B","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000027a3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-c@synthetic.invalid','',now(),'{}','{"business_name":"Gate Club C","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000027a4','00000000-0000-0000-0000-000000000000','authenticated','authenticated','gate-d@synthetic.invalid','',now(),'{}','{"business_name":"Gate Club D No Store","product_family_slug":"business","product_tier_key":"starter"}'),
 ('eeeeeeee-0000-0000-0000-0000000027b1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','Gate.Shopper@synthetic.invalid','',now(),'{}','{}');

insert into public.commerce_storefronts (client_id, store_name, store_slug, status, customer_accounts_enabled)
select c.id, v.name, v.slug, 'active', true
from (values ('eeeeeeee-0000-0000-0000-0000000027a1'::uuid, 'Gate A', 'gate-a'),
             ('eeeeeeee-0000-0000-0000-0000000027a2'::uuid, 'Gate B', 'gate-b'),
             ('eeeeeeee-0000-0000-0000-0000000027a3'::uuid, 'Gate C', 'gate-c')) as v(uid, name, slug)
join public.clients c on c.auth_user_id = v.uid;

-- Membership product: A on, C paused, D on (but D has no store), B none.
insert into public.client_products (client_id, product_family_slug, tier_key, status, source)
select c.id, 'membership', 'starter', v.st, 'owner'
from (values ('eeeeeeee-0000-0000-0000-0000000027a1'::uuid, 'active'), ('eeeeeeee-0000-0000-0000-0000000027a3'::uuid, 'paused'), ('eeeeeeee-0000-0000-0000-0000000027a4'::uuid, 'active')) as v(uid, st)
join public.clients c on c.auth_user_id = v.uid;

-- B, C and A each already hold a tier and the shopper as a member (inserted directly, as a client who set it up before the gate would have).
insert into public.commerce_member_tiers (client_id, storefront_id, name)
select s.client_id, s.id, 'Gold' from public.commerce_storefronts s where s.store_slug in ('gate-a', 'gate-b', 'gate-c');
insert into public.commerce_members (client_id, storefront_id, tier_id, email, status)
select t.client_id, t.storefront_id, t.id, 'gate.shopper@synthetic.invalid', 'active' from public.commerce_member_tiers t join public.commerce_storefronts s on s.id = t.storefront_id where s.store_slug in ('gate-a', 'gate-b', 'gate-c');

create or replace function pg_temp.as_user(uid uuid) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true);
  perform set_config('request.jwt.claim.role', case when uid is null then 'anon' else 'authenticated' end, true);
  perform set_config('request.jwt.claims', json_build_object('sub', coalesce(uid::text, ''), 'role', case when uid is null then 'anon' else 'authenticated' end)::text, true);
end $f$;
create or replace function pg_temp.fails(sql text, expected text) returns boolean language plpgsql as $f$
begin
  execute sql;
  return false;
exception when others then
  return sqlerrm like '%' || expected || '%';
end $f$;

do $$
declare
  ua uuid := 'eeeeeeee-0000-0000-0000-0000000027a1';
  ub uuid := 'eeeeeeee-0000-0000-0000-0000000027a2';
  uc uuid := 'eeeeeeee-0000-0000-0000-0000000027a3';
  ud uuid := 'eeeeeeee-0000-0000-0000-0000000027a4';
  shopper uuid := 'eeeeeeee-0000-0000-0000-0000000027b1';
  r jsonb;
  tier_a uuid;
  gate_text text := 'not available for your account';
  stage text := 'start';
begin
  stage := 'the gate keeps the 284 permissions (nothing opened up)';
  if has_function_privilege('anon', 'public.list_my_membership()', 'execute') or has_function_privilege('authenticated', 'public.nxq_member_owner_store()', 'execute') then raise exception 'permissions changed'; end if;

  stage := 'signed out is still refused first';
  perform pg_temp.as_user(null);
  if not pg_temp.fails('select public.list_my_membership()', 'Client workspace not found') then raise exception 'signed-out must be refused'; end if;

  stage := 'a client WITH Membership works as before';
  perform pg_temp.as_user(ua);
  r := public.list_my_membership();
  if jsonb_array_length(r->'tiers') <> 1 or jsonb_array_length(r->'members') <> 1 then raise exception 'A should see its own tier and member: %', r; end if;
  tier_a := (r->'tiers'->0->>'id')::uuid;
  perform public.save_my_member_tier(null, 'Silver', 'perk', true);
  perform public.save_my_member(null, 'new.member@example.com', 'Nia', null, tier_a, 'active', null, null);
  if (select count(*) from public.commerce_members m join public.commerce_storefronts s on s.id = m.storefront_id where s.store_slug = 'gate-a') <> 2 then raise exception 'A should now have 2 members'; end if;

  stage := 'a client WITHOUT Membership is refused on every owner function';
  perform pg_temp.as_user(ub);
  if not pg_temp.fails('select public.list_my_membership()', gate_text) then raise exception 'B list must be refused'; end if;
  if not pg_temp.fails($q$select public.save_my_member_tier(null, 'Mine', null, true)$q$, gate_text) then raise exception 'B save tier must be refused'; end if;
  if not pg_temp.fails(format('select public.save_my_member(null, %L, null, null, %L, %L, null, null)', 'x@example.com', tier_a, 'active'), gate_text) then raise exception 'B save member must be refused'; end if;
  if not pg_temp.fails(format('select public.remove_my_member(%L)', gen_random_uuid()), gate_text) then raise exception 'B remove must be refused'; end if;
  if not pg_temp.fails(format('select public.set_my_product_members_only(%L, true)', gen_random_uuid()), gate_text) then raise exception 'B members-only must be refused'; end if;
  if (select count(*) from public.commerce_member_tiers t join public.commerce_storefronts s on s.id = t.storefront_id where s.store_slug = 'gate-b') <> 1 then raise exception 'B data must be untouched (kept, not deleted)'; end if;

  stage := 'a paused Membership closes it at once; making it active opens it again';
  perform pg_temp.as_user(uc);
  if not pg_temp.fails('select public.list_my_membership()', gate_text) then raise exception 'paused must be refused'; end if;
  update public.client_products set status = 'active' where product_family_slug = 'membership' and client_id = (select id from public.clients where auth_user_id = uc);
  if jsonb_array_length(public.list_my_membership()->'tiers') <> 1 then raise exception 'active again must work'; end if;
  update public.client_products set status = 'cancelled' where product_family_slug = 'membership' and client_id = (select id from public.clients where auth_user_id = uc);
  if not pg_temp.fails('select public.list_my_membership()', gate_text) then raise exception 'cancelled must be refused'; end if;

  stage := 'the old store messages still come first for a client that has the product';
  perform pg_temp.as_user(ud);
  if not pg_temp.fails('select public.list_my_membership()', 'Create your storefront first') then raise exception 'no store must still say so'; end if;

  stage := 'the shopper question: members of a store with Membership are found, others are simply not members';
  perform pg_temp.as_user(shopper);
  if (public.get_my_membership_status('gate-a')->>'is_member')::boolean is not true then raise exception 'shopper is a member at A'; end if;
  if (public.get_my_membership_status('gate-b')->>'is_member')::boolean is not false then raise exception 'B has no Membership product: not a member'; end if;
  if public.get_my_membership_status('gate-b') ? 'tier' then raise exception 'B must reveal nothing about a member row'; end if;
  if (public.get_my_membership_status('gate-c')->>'is_member')::boolean is not false then raise exception 'C is cancelled: not a member'; end if;
exception when others then
  raise exception 'migration 314 test failed at stage "%": %', stage, sqlerrm;
end $$;

select 'DRAFT_TEST_OK';
rollback;
