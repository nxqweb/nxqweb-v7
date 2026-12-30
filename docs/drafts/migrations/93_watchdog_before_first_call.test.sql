-- Sidecar test for draft 93. Runs in a rolled-back transaction.
begin;
do $$ declare answer jsonb; who uuid; begin
  delete from public.automation_audit_log where event_type like '%dispatch_requested';
  answer := public.monitor_internal_edge_dispatch_network();
  if answer->>'ok' is distinct from 'true' or answer->>'nxq_dispatch_observed' is distinct from 'false' or answer->>'response_status_code' is not null then raise exception 'before the first call: %', answer; end if;

  -- With a call on record it still looks at exactly that call: one without an answer after 45 seconds counts as trouble.
  insert into public.automation_audit_log(event_type, details, created_at) values ('build_plan_dispatch_requested', '{"request_id":"987654321"}', now() - interval '2 minutes');
  answer := public.monitor_internal_edge_dispatch_network();
  if answer->>'network_unhealthy' is distinct from 'true' or answer->>'request_id' is distinct from '987654321' or answer->>'response_error' not like '%no response after 45 seconds%' then raise exception 'an unanswered call: %', answer; end if;

  if has_function_privilege('anon', 'public.monitor_internal_edge_dispatch_network()', 'execute') or has_function_privilege('authenticated', 'public.monitor_internal_edge_dispatch_network()', 'execute')
     or not has_function_privilege('service_role', 'public.monitor_internal_edge_dispatch_network()', 'execute') then raise exception 'who may run it changed'; end if;
end $$;
select 'DRAFT_TEST_OK' as result;
rollback;
