-- Regression test for migration 326 (promoted from draft 40; the read behind the Shield tab). Rolled-back transaction. Must end by selecting DRAFT_TEST_OK.
begin;
select set_config('request.jwt.claim.role', 'service_role', true);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('ffffffff-0000-0000-0000-0000000040a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sh-one@synthetic.invalid','',now(),'{}','{"business_name":"Shield One","product_family_slug":"business"}'),
 ('ffffffff-0000-0000-0000-0000000040a2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','sh-two@synthetic.invalid','',now(),'{}','{"business_name":"Shield Two","product_family_slug":"business"}');
insert into public.projects(client_id, project_name) select c.id, 'Shield site' from public.clients c where c.auth_user_id in ('ffffffff-0000-0000-0000-0000000040a1','ffffffff-0000-0000-0000-0000000040a2');

update public.projects set created_at = now() + interval '1 second' where project_name = 'Shield site'; -- signup may have made one too; the newest one counts

do $$
declare c1 uuid; p1 uuid; c2 uuid; f1 uuid; plan1 uuid; j jsonb;
begin
  select id into c1 from public.clients where auth_user_id = 'ffffffff-0000-0000-0000-0000000040a1';
  select id into c2 from public.clients where auth_user_id = 'ffffffff-0000-0000-0000-0000000040a2';
  select id into p1 from public.projects where client_id = c1 and project_name = 'Shield site';

  if has_function_privilege('anon', 'public.get_my_shield()', 'execute') then raise exception 'migration 326: visitors must not call it'; end if;

  -- nothing recorded yet: zeros for counts, null or empty for checks that never ran (never "fine")
  perform set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-0000000040a1', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  j := public.get_my_shield();
  if (j ->> 'watching')::boolean or j ->> 'url' is not null or j -> 'latest' <> '{}' or j -> 'stopped' <> '[]' or (j #>> '{totals,passed}')::int <> 0 or (j #>> '{uptime,passed}')::int <> 0 or jsonb_typeof(j -> 'domain') <> 'null' or (j #>> '{restore_points,count}')::int <> 0 then raise exception 'migration 326: the empty answer is wrong: %', j; end if;

  perform set_config('request.jwt.claim.role', 'service_role', true);
  insert into public.business_lead_forms(client_id, project_id, form_name, allowed_origins) values (c1, p1, 'Shield form', array['https://example.com']) returning id into f1;
  insert into public.business_lead_intake_attempts(form_id, client_id, request_fingerprint_hash, outcome, created_at) values
    (f1, c1, 'secret-hash-a', 'spam', now()), (f1, c1, 'secret-hash-a', 'spam', now()), (f1, c1, 'secret-hash-b', 'rate_limited', now()),
    (f1, c1, 'secret-hash-c', 'accepted', now()), (f1, c1, 'secret-hash-d', 'rejected', now()), (f1, c1, 'secret-hash-a', 'spam', now() - interval '40 days');
  perform public.nxq_shield_record(c1, 'booking', 'trap', 'secret-hash-e');
  perform public.nxq_shield_record(c1, 'booking', 'passed', 'secret-hash-e');
  perform public.nxq_shield_record(c2, 'order', 'trap', 'secret-hash-f');

  insert into public.website_maintenance_plans(client_id, project_id, status, monitored_url) values (c1, p1, 'active', 'https://example.com') returning id into plan1;
  insert into public.website_maintenance_tasks(maintenance_plan_id, client_id, project_id, task_type, status, attempts, completed_at, idempotency_key, result, last_error) values
    (plan1, c1, p1, 'uptime_check', 'completed', 1, now() - interval '2 hours', 't40-1', '{"healthy":true}', null),
    (plan1, c1, p1, 'uptime_check', 'completed', 2, now() - interval '1 hour', 't40-2', '{"healthy":true}', null),
    (plan1, c1, p1, 'uptime_check', 'blocked', 3, null, 't40-3', '{}', 'secret internal error'),
    (plan1, c1, p1, 'uptime_check', 'queued', 0, null, 't40-4', '{}', null),
    (plan1, c1, p1, 'ssl_check', 'completed', 1, now(), 't40-5', '{"healthy":true}', null),
    (plan1, c1, p1, 'security_scan', 'completed', 1, now(), 't40-6', '{"healthy":false,"security_headers":{"referrer_policy":false}}', null);

  -- a trigger queues every new check, so the results are set afterwards, the way the worker does it
  update public.website_maintenance_tasks t set status = v.s, attempts = v.a, completed_at = v.c
  from (values ('t40-1','completed',1,now() - interval '2 hours'), ('t40-2','completed',2,now() - interval '1 hour'), ('t40-3','blocked',3,null), ('t40-5','completed',1,now()), ('t40-6','completed',1,now())) v(k, s, a, c)
  where t.idempotency_key = v.k;

  perform set_config('request.jwt.claim.role', 'authenticated', true);
  j := public.get_my_shield();
  if j -> 'totals' <> '{"passed":2,"trap":3,"too_many":1,"failed_check":1}' then raise exception 'migration 326: totals are wrong (old rows or another business counted?): %', j -> 'totals'; end if;
  if jsonb_array_length(j -> 'stopped') <> 4 or not (j -> 'stopped') @> '[{"form":"contact","reason":"trap","tries":2}]' or not (j -> 'stopped') @> '[{"form":"booking","reason":"trap","tries":1}]' then raise exception 'migration 326: the list is wrong: %', j -> 'stopped'; end if;
  if not (j ->> 'watching')::boolean or j ->> 'url' <> 'https://example.com' then raise exception 'migration 326: the watched site is wrong: %', j; end if;
  if j -> 'uptime' <> '{"passed":2,"recovered":1,"failed":1}' then raise exception 'migration 326: uptime counts are wrong: %', j -> 'uptime'; end if;
  if (j #>> '{latest,uptime_check,ok}')::boolean or not (j #>> '{latest,ssl_check,ok}')::boolean or (j #>> '{latest,security_scan,ok}')::boolean or j #> '{latest,backup_check}' is not null or (j #>> '{latest,security_scan,headers,referrer_policy}')::boolean then raise exception 'migration 326: the newest checks are wrong: %', j -> 'latest'; end if;
  if j::text like '%secret%' then raise exception 'migration 326: something internal leaked'; end if;

  -- the other business sees only its own
  perform set_config('request.jwt.claim.sub', 'ffffffff-0000-0000-0000-0000000040a2', true);
  j := public.get_my_shield();
  if j -> 'totals' <> '{"passed":0,"trap":1,"too_many":0,"failed_check":0}' or (j #>> '{uptime,passed}')::int <> 0 then raise exception 'migration 326: another business leaked in: %', j; end if;
  begin
    perform set_config('request.jwt.claim.sub', '99999999-0000-0000-0000-000000000000', true);
    perform public.get_my_shield(); raise exception 'migration 326: a stranger got an answer';
  exception when others then if sqlerrm <> 'Client account not found.' then raise; end if; end;
end $$;
select 'DRAFT_TEST_OK';
rollback;
