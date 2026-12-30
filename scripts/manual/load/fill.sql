-- Fills the database of scripts/manual/harness/local-stack.mjs with a big pretend business, to see what gets slow. Only for that throwaway database. See scripts/manual/README.md.
-- Every client that already is in it is copied until there are 2,000; then the busy tables get the rows of about a year. One store, one booking page and one website are made far bigger than the rest.
set client_min_messages = warning;
begin;
do $$ begin if to_regclass('net.sent') is null then raise exception 'this only runs on the throwaway database of local-stack.mjs'; end if; end $$; -- only the stand-in has that table
set session_replication_role = replica;
select setseed(0.42);

create temporary table own_ids(id uuid primary key);
insert into own_ids select auth_user_id from public.clients where auth_user_id is not null on conflict do nothing;
do $$ declare t text; begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables b using (table_schema, table_name) where table_schema = 'public' and table_type = 'BASE TABLE' and column_name = 'client_id' and udt_name = 'uuid' loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id' and udt_name = 'uuid') then
      execute format('insert into own_ids select id from public.%I where client_id is not null on conflict do nothing', t);
    end if;
  end loop;
  insert into own_ids select id from public.clients on conflict do nothing;
  insert into own_ids select nxq_account_id from public.clients where nxq_account_id is not null on conflict do nothing;
end $$;

-- p_filter picks the rows, n is the copy's number. A copy keeps shared ids (plans, products) and gets its own for everything that belongs to the client.
create or replace function pg_temp.copy_rows(p_table text, p_filter text, p_from int, p_to int, p_same_client boolean default false) returns bigint language plpgsql as $$
declare cols text; vals text; made bigint;
begin
  with u as (select a.attname, bool_or(not exists (select 1 from unnest(i.indkey::int2[]) k join pg_attribute b on b.attrelid = i.indrelid and b.attnum = k and b.atttypid = 'uuid'::regtype)) as alone
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey::int2[]) where i.indrelid = format('public.%I', p_table)::regclass and i.indisunique group by 1)
  select string_agg(quote_ident(c.column_name), ',' order by ordinal_position), string_agg(case
      when c.udt_name = 'uuid' and p_same_client and c.column_name = 'id' then 'gen_random_uuid()'
      when c.udt_name = 'uuid' and not p_same_client then format('case when s.%1$I in (select id from own_ids) then md5(s.%1$I::text || n)::uuid else s.%1$I end', c.column_name)
      when c.udt_name in ('text', 'varchar') and (u.alone or (p_same_client and u.attname is not null)) then format('case when s.%1$I like ''%%@%%'' then ''n'' || n || s.%1$I else s.%1$I || ''-'' || n end', c.column_name)
      when p_same_client and c.column_name = 'created_at' then 's.created_at - (random() * 360) * interval ''1 day'''
      else 's.' || quote_ident(c.column_name) end, ',' order by ordinal_position)
    into cols, vals from information_schema.columns c left join u on u.attname = c.column_name where c.table_schema = 'public' and c.table_name = p_table and c.is_generated = 'NEVER' and c.is_identity = 'NO';
  execute format('insert into public.%I(%s) select %s from public.%I s cross join generate_series(%s, %s) n where %s on conflict do nothing', p_table, cols, vals, p_table, p_from, p_to, p_filter);
  get diagnostics made = row_count; return made;
end $$;

do $$ declare t text; copies int := ceil(2000.0 / (select count(*) from public.clients)); begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables b using (table_schema, table_name) where table_schema = 'public' and table_type = 'BASE TABLE' and column_name = 'client_id' and udt_name = 'uuid' loop
    perform pg_temp.copy_rows(t, 's.client_id is not null', 1, copies);
  end loop;
  perform pg_temp.copy_rows('nxq_accounts', 'true', 1, copies);
  perform pg_temp.copy_rows('clients', 'true', 1, copies);
  insert into auth.users(id, aud, role, email, raw_user_meta_data, encrypted_password, email_confirmed_at, created_at) select md5(u.id::text || n)::uuid, u.aud, u.role, 'n' || n || u.email, u.raw_user_meta_data, u.encrypted_password, now(), now() from auth.users u cross join generate_series(1, copies) n where u.id in (select id from own_ids) on conflict do nothing;
end $$;
update public.clients c set business_name = business_name || ' ' || substr(c.id::text, 1, 6), created_at = c.created_at - random() * interval '360 days', contact_email = coalesce((select email from auth.users u where u.id = c.auth_user_id), contact_email) where c.id not in (select id from own_ids);

-- what the platform itself writes down all year
select pg_temp.copy_rows('automation_audit_log', 'true', 1, 5, true), pg_temp.copy_rows('automation_jobs', $f$s.status not in ('queued','running')$f$, 1, 10, true), pg_temp.copy_rows('activity_logs', 'true', 1, 20, true), pg_temp.copy_rows('client_messages', 'true', 1, 20, true), pg_temp.copy_rows('payment_records', 'true', 1, 11, true), pg_temp.copy_rows('notification_deliveries', $f$s.status in ('delivered','sent','cancelled','failed')$f$, 1, 10, true);
insert into public.notification_deliveries(client_id, channel, recipient_kind, recipient_reference, template_key, subject, body, status, delivered_at, created_at)
  select c.id, k.channel, k.recipient_kind, k.recipient_reference, k.template_key, k.subject, k.body, 'delivered', now(), now() - random() * interval '360 days' from public.clients c cross join generate_series(1, 40) n cross join lateral (select * from public.notification_deliveries d where n > 0 limit 1) k;

-- stores: 25 products and 15 orders each, one with 20,000 products and 100,000 orders
create temporary table stores as select s.id, s.client_id, row_number() over (order by s.created_at, s.id) as nr from public.commerce_storefronts s;
update public.commerce_storefronts set status = 'active';
insert into public.commerce_categories(client_id, storefront_id, name, slug) select client_id, id, 'Group ' || n, 'group-' || n from stores cross join generate_series(1, 5) n;
insert into public.commerce_products(client_id, storefront_id, name, slug, short_description, description, status, base_price, category_id, created_at)
  select s.client_id, s.id, (array['Candle','Mug','Lamp','Chair','Soap','Shirt'])[1 + n % 6] || ' ' || n, 'item-' || n, 'A made-up thing', repeat('Made-up words about this thing. ', 12), case when n % 10 = 0 then 'draft' else 'active' end, 5 + n % 90,
    (select k.id from public.commerce_categories k where k.storefront_id = s.id and k.slug = 'group-' || (1 + n % 5)), now() - random() * interval '300 days'
  from stores s cross join lateral generate_series(1, case when nr = 1 then 20000 else 25 end) n;
insert into public.commerce_product_variants(client_id, storefront_id, product_id, title, sku, price, inventory_quantity, is_default) select client_id, storefront_id, id, 'Standard', 'SKU-' || slug, base_price, (random() * 60)::int, true from public.commerce_products;
insert into public.commerce_product_media(client_id, storefront_id, product_id, storage_path, file_name, is_primary) select client_id, storefront_id, id, client_id || '/' || id || '/1.webp', '1.webp', true from public.commerce_products;
insert into public.commerce_customers(client_id, storefront_id, email, first_name, last_name, created_at) select client_id, id, 'shopper' || n || '@example.com', 'Shopper', 'No ' || n, now() - random() * interval '360 days' from stores cross join lateral generate_series(1, case when nr = 1 then 30000 else 10 end) n;
insert into public.commerce_orders(client_id, storefront_id, order_number, status, payment_status, fulfillment_status, fulfillment_stage, subtotal, grand_total, customer_email, customer_name, placed_at, paid_at, created_at)
  select s.client_id, s.id, 'NXQ-' || nr || '-' || n, k.a, k.b, k.c, k.d, 40, 40, 'shopper' || (1 + n % (case when nr = 1 then 30000 else 10 end)) || '@example.com', 'Shopper No ' || n, k.at, k.at, k.at
  from stores s cross join lateral generate_series(1, case when nr = 1 then 100000 else 15 end) n cross join lateral (select case n % 5 when 0 then 'pending' when 1 then 'confirmed' else 'completed' end a, case n % 5 when 0 then 'unpaid' else 'paid' end b, case when n % 5 > 1 then 'fulfilled' else 'unfulfilled' end c, case when n % 5 > 1 then 'delivered' else 'new' end d, now() - (n % 360) * interval '1 day' - n * interval '1 second' as at) k;
insert into public.commerce_order_items(client_id, storefront_id, order_id, product_id, variant_id, product_name, quantity, unit_price, line_total, created_at)
  select o.client_id, o.storefront_id, o.id, p.id, v.id, p.name, 1, 20, 20, o.created_at from (select *, row_number() over (partition by storefront_id order by id) as k from public.commerce_orders) o cross join generate_series(0, 1) n
  join (select *, row_number() over (partition by storefront_id order by id) as k from public.commerce_products) p on p.storefront_id = o.storefront_id and p.k = 1 + (o.k + n * 7) % 25 join public.commerce_product_variants v on v.product_id = p.id;
insert into public.commerce_order_events(client_id, storefront_id, order_id, event_type, to_status, created_at) select client_id, storefront_id, id, 'created', status, created_at from public.commerce_orders;
insert into public.commerce_usage_events(client_id, usage_type, resource_id, occurred_at) select client_id, 'product_created', id, created_at from public.commerce_orders on conflict do nothing;
insert into public.commerce_customer_requests(client_id, request_type, customer_name, customer_email, product_name, description, created_at) select client_id, 'custom_order', 'Shopper No ' || n, 'shopper' || n || '@example.com', 'Something special', 'Made-up wish number ' || n, now() - random() * interval '360 days' from stores cross join lateral generate_series(1, case when nr = 1 then 5000 else 4 end) n;

-- booking pages: 500 with 60 requests each, one with 30,000
create temporary table books as select p.client_id, p.id as project_id, gen_random_uuid() as id, row_number() over (order by p.created_at, p.id) as nr from public.projects p order by p.created_at, p.id limit 501;
insert into public.booking_workspaces(id, client_id, project_id, status, timezone, public_slug, public_enabled, display_name, minimum_lead_minutes, launch_enabled) select id, client_id, project_id, 'ready', 'America/Los_Angeles', 'load-book-' || nr, true, 'Pretend bookings ' || nr, 60, true from books on conflict do nothing;
delete from books b where not exists (select 1 from public.booking_workspaces w where w.id = b.id);
insert into public.booking_service_definitions(workspace_id, client_id, project_id, service_key, name, duration_minutes) select id, client_id, project_id, 'service-' || n, 'Service ' || n, 30 from books cross join generate_series(1, 6) n;
insert into public.booking_availability_rules(workspace_id, client_id, project_id, weekday, start_local, end_local) select id, client_id, project_id, d, '09:00', '17:00' from books cross join generate_series(0, 6) d;
insert into public.booking_appointment_requests(workspace_id, client_id, project_id, service_definition_id, idempotency_key, status, requested_start_at, requested_end_at, timezone, contact_name, contact_email, created_at)
  select b.id, b.client_id, b.project_id, (select s.id from public.booking_service_definitions s where s.workspace_id = b.id and s.service_key = 'service-1'), 'load-' || nr || '-' || n, case when n % 20 = 0 then 'requested' when n % 7 = 0 then 'declined' else 'confirmed' end, k.at, k.at + interval '30 minutes', 'America/Los_Angeles', 'Visitor ' || n, 'visitor' || n || '@example.com', k.at - interval '9 days'
  from books b cross join lateral generate_series(1, case when nr = 1 then 30000 else 60 end) n cross join lateral (select date_trunc('hour', now()) + interval '40 days' - n * interval '45 minutes' as at) k;
insert into public.booking_confirmed_appointments(workspace_id, client_id, project_id, request_id, service_definition_id, resource_id, starts_at, ends_at, blocked_during) select workspace_id, client_id, project_id, id, service_definition_id, workspace_id, requested_start_at, requested_end_at, tstzrange(requested_start_at, requested_end_at) from public.booking_appointment_requests where status = 'confirmed';

-- websites: leads, visits, checks
insert into public.client_leads(client_id, project_id, status, contact_name, contact_email, message, created_at, first_seen_at)
  select client_id, id, (array['new','contacted','won','lost'])[1 + n % 4], 'Visitor ' || n, 'visitor' || n || '@example.com', 'Can you call me about a made-up job?', k.at, k.at from (select *, row_number() over (order by created_at, id) as nr from public.projects) p cross join lateral generate_series(1, case when nr = 1 then 50000 else 40 end) n cross join lateral (select now() - random() * n * interval '0 day' - random() * interval '360 days' as at) k;
insert into public.website_analytics_events(analytics_profile_id, client_id, project_id, event_type, page_path, anonymous_session_key, normalized_x, normalized_y, consent_version, occurred_at, created_at)
  select id, client_id, project_id, case when n % 3 = 0 then 'click' else 'page_view' end, '/' || (array['','services','about','contact'])[1 + n % 4], 'visit-' || (n / 4), 0.5, 0.5, 'v1', k.at, k.at from (select *, row_number() over (order by created_at, id) as nr from public.website_analytics_profiles) a cross join lateral generate_series(1, case when nr = 1 then 200000 else 700 end) n cross join lateral (select now() - random() * interval '80 days' as at) k;
insert into public.website_analytics_daily_rollups(analytics_profile_id, client_id, project_id, rollup_date, page_views, clicks) select id, client_id, project_id, current_date - n, 12, 4 from public.website_analytics_profiles cross join generate_series(1, 180) n;
insert into public.website_health_checks(security_profile_id, client_id, project_id, check_type, status, http_status, response_time_ms, checked_at, created_at) select id, client_id, project_id, 'uptime', 'healthy', 200, 180, now() - n * interval '6 hours', now() - n * interval '6 hours' from public.website_security_profiles cross join generate_series(1, 200) n;
insert into public.website_change_requests(client_id, project_id, request_type, title, description, status, submitted_at, created_at) select client_id, id, 'content', 'New hours ' || n, 'We open one hour later on day ' || n, case when n = 1 then 'needs_info' else 'published' end, now() - n * interval '9 days', now() - n * interval '9 days' from public.projects cross join generate_series(1, 20) n;
insert into public.client_domains(client_id, domain_name, status, ownership_confirmed) select id, 'load-' || substr(id::text, 1, 13) || '.example.com', 'owner_review', true from public.clients on conflict do nothing;
insert into public.nxq_sales_prospects(business_name, contact_email, status, lead_score, normalized_domain, created_at) select 'Pretend prospect ' || n, 'prospect' || n || '@example.com', (array['research','qualified','contacted','lost'])[1 + n % 4], n % 100, 'prospect' || n || '.example.com', now() - random() * interval '360 days' from generate_series(1, 20000) n;
commit;
set session_replication_role = origin;
analyze;
