#!/usr/bin/env node
// LOCAL REHEARSAL ONLY (2026-12-10): in a DISPOSABLE local Postgres built from every migration, find what deleting a client row would do. It never touches Supabase.
// Reports (1) every foreign key to clients and its delete rule, read from the catalog; (2) tables reachable by cascade that other tables reference WITHOUT cascade (possible blockers);
// (3) delete triggers on the tables a cascade would touch; (4) tables with a client_id column but no foreign key to clients (rows a cascade would leave behind);
// (5) a live test: create a fake client with some rows, delete it, and count rows left behind. Stand-ins replace Supabase platform pieces, so this is NOT a staging reproduction.
// Usage: NXQ_LOCAL_PG_OS_USER=postgres node scripts/rehearse-client-delete.mjs      Exit: 0 report printed | 2 environment problem.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const root = process.cwd();
const osUser = process.env.NXQ_LOCAL_PG_OS_USER || "";
const dbName = `nxq_rehearse_${crypto.randomBytes(4).toString("hex")}`;
const requiredRoles = ["anon", "authenticated", "service_role", "authenticator"];
const createdRoles = [];
let databaseCreated = false;
const shellQuote = (v) => `'${String(v).replace(/'/g, "'\\''")}'`;
function psql({ db = "postgres", sql, tuples = false, stopOnError = true, singleTransaction = false }) {
  const flags = ["-X", "-q", "-d", db, "-v", `ON_ERROR_STOP=${stopOnError ? 1 : 0}`];
  if (tuples) flags.push("-At", "-F", "|");
  if (singleTransaction) flags.push("-1");
  flags.push("-f", "-");
  let command = "psql"; let args = flags;
  if (osUser && process.getuid?.() === 0) { command = "su"; args = [osUser, "-c", ["psql", ...flags].map(shellQuote).join(" ")]; }
  const run = spawnSync(command, args, { input: sql, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: run.status, stdout: run.stdout || "", stderr: run.stderr || "" };
}
function teardown() {
  if (databaseCreated) { psql({ sql: `select pg_terminate_backend(pid) from pg_stat_activity where datname='${dbName}' and pid<>pg_backend_pid();\ndrop database if exists "${dbName}";` }); databaseCreated = false; }
  for (const role of createdRoles.splice(0)) psql({ sql: `drop role if exists ${role};` });
}
function problem(message) { console.error(`ENVIRONMENT PROBLEM: ${message}`); teardown(); process.exit(2); }
process.on("SIGINT", () => { teardown(); process.exit(130); });

const have = psql({ sql: "select 1;", tuples: true });
if (have.status !== 0) problem("no local PostgreSQL reachable (start one and set NXQ_LOCAL_PG_OS_USER=postgres when running as root)");
const existing = psql({ sql: `select rolname from pg_roles where rolname in (${requiredRoles.map((r) => `'${r}'`).join(",")});`, tuples: true }).stdout.split("\n").filter(Boolean);
for (const role of requiredRoles.filter((r) => !existing.includes(r))) { const c = psql({ sql: `create role ${role} nologin${role === "service_role" ? " bypassrls" : ""};` }); if (c.status !== 0) problem(`cannot create role ${role}`); createdRoles.push(role); }
if (psql({ sql: `create database "${dbName}";` }).status !== 0) problem("cannot create database");
databaseCreated = true;
const stubs = psql({ db: dbName, sql: fs.readFileSync(path.join(root, "scripts/sql/local-full-schema/stubs.sql"), "utf8"), singleTransaction: true });
if (stubs.status !== 0) problem("stand-in SQL failed");

const dir = path.join(root, "supabase/migrations");
let failed = 0;
for (const file of fs.readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) {
  let sql = fs.readFileSync(path.join(dir, file), "utf8");
  sql = sql.replace(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?(pg_cron|supabase_vault|pg_net)"?[^;]*;/gi, "select 1;");
  if (file.startsWith("197_")) sql = `select vault.create_secret('https://disposable-local-placeholder.supabase.co/functions/v1/provision-project-infrastructure','nxq_automation_edge_url','LOCAL PLACEHOLDER');\nselect vault.create_secret('local-disposable-placeholder-token','nxq_automation_worker_token','LOCAL PLACEHOLDER');\n${sql}`;
  if (psql({ db: dbName, sql, singleTransaction: true }).status !== 0) { failed += 1; console.log(`migration did not apply: ${file}`); }
}
if (failed) problem(`${failed} migration(s) did not apply, so the rehearsal would not be trustworthy`);
console.log("All migrations applied to the disposable database.\n");

const section = (title, sql) => { console.log(`## ${title}`); const r = psql({ db: dbName, sql, tuples: true, stopOnError: false }); console.log(r.stdout.trim() || "(none)"); if (r.stderr.trim()) console.log(r.stderr.trim().split("\n").map((l) => `notice: ${l.replace(/^psql:<stdin>:\d+: /, "")}`).join("\n")); console.log(""); };

section("1. Delete rules of every foreign key pointing at clients (rule|count)", `
select case confdeltype when 'c' then 'cascade' when 'n' then 'set null' when 'd' then 'set default' when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' end as rule, count(*)
from pg_constraint where contype='f' and confrelid='public.clients'::regclass group by 1 order by 2 desc;`);

section("1b. Any foreign key to clients that is NOT cascade (table|column rule)", `
select conrelid::regclass::text || '|' || conname || '|' || case confdeltype when 'n' then 'set null' when 'd' then 'set default' when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' end
from pg_constraint where contype='f' and confrelid='public.clients'::regclass and confdeltype <> 'c' order by 1;`);

section("2. Possible blockers: a table reached by cascade is referenced by another table with NO ACTION or RESTRICT (referencing table|constraint|referenced table|rule)", `
with recursive reach(rel) as (
  select 'public.clients'::regclass::oid
  union
  select c.conrelid from pg_constraint c join reach r on c.confrelid = r.rel where c.contype='f' and c.confdeltype='c'
)
select c.conrelid::regclass::text || '|' || c.conname || '|' || c.confrelid::regclass::text || '|' || case c.confdeltype when 'a' then 'NO ACTION' when 'r' then 'RESTRICT' end
from pg_constraint c join reach r on c.confrelid = r.rel
where c.contype='f' and c.confdeltype in ('a','r') order by 1;`);

section("3. Row-level DELETE triggers on tables a cascade would touch (table|trigger|function)", `
with recursive reach(rel) as (
  select 'public.clients'::regclass::oid
  union
  select c.conrelid from pg_constraint c join reach r on c.confrelid = r.rel where c.contype='f' and c.confdeltype='c'
)
select t.tgrelid::regclass::text || '|' || t.tgname || '|' || t.tgfoid::regproc::text
from pg_trigger t join reach r on t.tgrelid = r.rel
where not t.tgisinternal and (t.tgtype & 8) = 8 order by 1;`);

section("4. Tables with a client_id column but NO foreign key to clients on it (rows a cascade would leave behind)", `
select c.table_name from information_schema.columns c
join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
where c.table_schema='public' and c.column_name='client_id'
and not exists (select 1 from pg_constraint k where k.contype='f' and k.confrelid='public.clients'::regclass and k.conrelid=('public.'||quote_ident(c.table_name))::regclass
  and (select attname from pg_attribute where attrelid=k.conrelid and attnum=k.conkey[1]) = 'client_id')
order by 1;`);

section("5. Live test: fake client with a storefront, product and variant is deleted; rows left behind (table|rows) and the login", `
select set_config('request.jwt.claim.role', 'service_role', false);
insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
 ('eeeeeeee-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','rehearsal@synthetic.invalid','',now(),'{}','{"business_name":"Rehearsal Co","product_family":"commerce"}');
do $$
declare cid uuid; f uuid; p uuid; v uuid; r record; n bigint;
begin
  select id into cid from public.clients where auth_user_id = 'eeeeeeee-0000-0000-0000-0000000000a1';
  if cid is null then raise exception 'fixture client not created'; end if;
  insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (cid,'Rehearsal','rehearsal','active') returning id into f;
  insert into public.commerce_products(client_id, storefront_id, name, slug) values (cid,f,'Thing','thing') returning id into p;
  insert into public.commerce_product_variants(client_id, storefront_id, product_id, title) values (cid,f,p,'One') returning id into v;
  begin
    delete from public.clients where id = cid;
    raise notice 'DELETE_OK';
  exception when others then raise notice 'DELETE_BLOCKED: %', sqlerrm;
    return;
  end;
  for r in select c.table_name from information_schema.columns c join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE' where c.table_schema='public' and c.column_name='client_id' loop
    execute format('select count(*) from public.%I where client_id = %L', r.table_name, cid) into n;
    if n > 0 then raise notice 'LEFT_BEHIND|%|%', r.table_name, n; end if;
  end loop;
  select count(*) into n from auth.users where id = 'eeeeeeee-0000-0000-0000-0000000000a1';
  raise notice 'LOGIN_STILL_EXISTS|%', n;
end $$;`);
if (process.env.REHEARSE_CLEANOUT === "1") {
  // Rehearse docs/drafts/cleanout/test_client_cleanout.sql on fake data: 26 test clients (one with an order and a file record), one client to keep (with an order and a job). Nothing real.
  const keepId = "dddddddd-0000-0000-0000-000000000001";
  const names = [...Array.from({ length: 17 }, (_, i) => `NXQ QA Disposable QA-${String(i).padStart(12, "0")}`), "Proof Test Plumbing", "Tier Test Starter", "Tier Test Growth", "Tier Test Intelligence", "Tier Test Enterprise", "Email Test Tree Service", "Email Test Tree Service 2", "NXQ QA Tree Service 01", "NXQ QA Tree Service 02"];
  const users = [["keep", "Keep Client Co", keepId], ...names.map((n, i) => ["t" + i, n, `dddddddd-0000-0000-0000-${String(i + 10).padStart(12, "0")}`])];
  const insertUsers = users.map(([k, n, id]) => `insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values ('${id}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','${k}@synthetic.invalid','',now(),'{}','{"business_name":"${n}","product_family":"commerce"}');`).join("\n");
  const fixtures = `select set_config('request.jwt.claim.role','service_role',false);\n${insertUsers}
do $$ declare c record; f uuid; o uuid; begin
  for c in select id from public.clients where business_name in ('Keep Client Co','Email Test Tree Service 2') loop
    insert into public.commerce_storefronts(client_id, store_name, store_slug, status) values (c.id,'S'||left(c.id::text,6),'s'||left(c.id::text,6),'active') returning id into f;
    insert into public.commerce_orders(client_id, storefront_id, order_number) values (c.id,f,'N-'||left(c.id::text,6)) returning id into o;
    insert into public.commerce_order_items(client_id, storefront_id, order_id, product_name, quantity, unit_price, line_total) values (c.id,f,o,'Thing',1,1,1);
  end loop;
  insert into public.client_files(client_id, storage_path, file_name) select id, 'x/'||id::text, 'a.png' from public.clients where business_name = 'Proof Test Plumbing';
  insert into public.automation_jobs(client_id, job_type, status, idempotency_key) select id, 'website_check_preview', 'queued', 'rehearsal-keep-job' from public.clients where business_name = 'Keep Client Co';
end $$;`;
  const script = fs.readFileSync(path.join(root, "docs/drafts/cleanout/test_client_cleanout.sql"), "utf8");
  section("6a. Fixtures created (26 test clients plus 1 to keep)", fixtures + "\nselect count(*) from public.clients;");
  const keepClientId = psql({ db: dbName, sql: "select id from public.clients where business_name = 'Keep Client Co';", tuples: true }).stdout.trim();
  if (!/^[0-9a-f-]{36}$/.test(keepClientId)) problem("fixture client to keep was not created");
  const filled = script.replace("<REAL_CLIENT_ID>", keepClientId);
  section("6b. SAFETY CONTROL: the unfilled placeholder must fail", script);
  section("6c. SAFETY CONTROL: a stored file still exists, so the script must refuse", `insert into storage.buckets(id,name) values ('client-files','client-files') on conflict do nothing; insert into storage.objects(bucket_id,name) select 'client-files', storage_path from public.client_files limit 1;\n` + filled + "\n");
  section("6d. Remove that stored file, then the real dry run (must end in a rollback, 26 removed, 1 kept, kept client's job intact)", `delete from storage.objects;\n` + filled);
  section("6e. SAFETY CONTROL: with one test client missing the count check must refuse", `delete from public.clients where business_name = 'Tier Test Growth';\n` + filled);
  section("6f. After the dry runs: 27 fixtures minus the one client deleted on purpose in 6e, so 26 expected", "select count(*) from public.clients;");
}
teardown();
console.log("Done. The disposable database was dropped. Nothing outside this machine was touched.");
