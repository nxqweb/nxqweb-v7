-- 349 (promoted from draft 78, owner yes; NOT applied until the guarded staging run). opening Rewards twice at the same moment works.
-- Why: the first visit to the Rewards page makes the client's referral code. Two tabs (or a double load) could both see "no code yet" and both add one; the second got a database error and an
-- empty page until the next reload. Nothing was ever saved twice: the table allows one code per client.
-- What: the second one now uses the code the first one made. Only this one function is replaced, with the text of migration 332 and two changed lines. No table, column, policy or grant changes.
create or replace function public.nxq_ensure_referral_profile(target_client_id uuid default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare c uuid; p public.nxq_referral_profiles%rowtype; candidate text;
begin
  c:=coalesce(target_client_id,public.current_client_id());
  if c is null then raise exception 'Client workspace not found.'; end if;
  if target_client_id is not null and target_client_id<>public.current_client_id() and not public.is_nxq_owner() and auth.role()<>'service_role' then raise exception 'Access denied.'; end if;
  select * into p from public.nxq_referral_profiles where client_id=c;
  if not found then
    candidate:=coalesce(nullif(upper(left(regexp_replace(public.brand_company_name(),'[^A-Za-z]','','g'),3)),''),'REF')||upper(substr(replace(gen_random_uuid()::text,'-',''),1,9));
    insert into public.nxq_referral_profiles(client_id,referral_code) values(c,candidate) on conflict (client_id) do nothing returning * into p;
    if not found then select * into p from public.nxq_referral_profiles where client_id=c; end if;
  end if;
  return jsonb_build_object('client_id',p.client_id,'referral_code',p.referral_code,'status',p.status);
end; $$;
