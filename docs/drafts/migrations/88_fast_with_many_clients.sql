-- DRAFT 88, NOT APPLIED. Keeps pages fast when there are thousands of clients. Found with a load test on 2026-12-28 (scripts/manual/load): 2,000 made-up clients, 118,000 orders, 760,000 page visits.
--   1. Row rules asked "who is this?" again for every single row. With 118,000 orders in the table, opening the orders page of a store with 15 orders took 4 to 8 seconds, and the hosted
--      database stops a page's question after 8. Now each rule asks once per question. The rules themselves stay word for word the same: the same people see and change the same rows.
--   2. Indexes on columns that pages, timers and deletes look things up by and that had none.
-- No table, function, right or answer changes. Test: 88_fast_with_many_clients.test.sql. Rollback: the indexes can be dropped; the rules can stay, they mean the same.
set local search_path = public;

do $$
declare rule record; who constant text := '(?<!select )\m((?:public\.)?(?:current_client_id|is_nxq_owner|current_nxq_account_id)\(\))'; new_using text; new_check text; changed integer := 0;
begin
  for rule in select tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' and (coalesce(qual, '') ~* who or coalesce(with_check, '') ~* who) order by 1, 2 loop
    new_using := regexp_replace(rule.qual, who, '(select \1)', 'gi'); new_check := regexp_replace(rule.with_check, who, '(select \1)', 'gi');
    execute format('alter policy %I on public.%I', rule.policyname, rule.tablename)
      || case when new_using is null then '' else ' using (' || new_using || ')' end || case when new_check is null then '' else ' with check (' || new_check || ')' end;
    changed := changed + 1;
  end loop;
  raise notice '% row rules now ask once per question.', changed;
end $$;

-- Read by client on every page or in every timer.
create index if not exists payment_records_client_created_idx on public.payment_records(client_id, created_at desc);
create index if not exists client_intakes_client_idx on public.client_intakes(client_id);
create index if not exists website_automation_runs_client_idx on public.website_automation_runs(client_id);
create index if not exists owner_approval_requests_client_idx on public.owner_approval_requests(client_id);
create index if not exists activity_logs_client_created_idx on public.activity_logs(client_id, created_at desc);
create index if not exists automation_audit_log_client_created_idx on public.automation_audit_log(client_id, created_at desc);
create index if not exists automation_escalations_client_idx on public.automation_escalations(client_id);
create index if not exists website_analytics_daily_rollups_client_idx on public.website_analytics_daily_rollups(client_id, rollup_date desc);
create index if not exists commerce_product_variants_client_idx on public.commerce_product_variants(client_id);
create index if not exists commerce_product_media_client_idx on public.commerce_product_media(client_id);
-- Looked up when a product, category, job or project is removed: without them the database reads the whole other table for every removed row.
create index if not exists commerce_order_items_product_idx on public.commerce_order_items(product_id);
create index if not exists commerce_order_items_variant_idx on public.commerce_order_items(variant_id);
create index if not exists commerce_products_category_idx on public.commerce_products(category_id);
create index if not exists commerce_product_media_variant_idx on public.commerce_product_media(variant_id) where variant_id is not null;
create index if not exists commerce_inventory_movements_product_idx on public.commerce_inventory_movements(product_id);
create index if not exists automation_audit_log_job_idx on public.automation_audit_log(automation_job_id) where automation_job_id is not null;
