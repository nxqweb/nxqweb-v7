// Makes the throwaway database of local-stack.mjs keep to the same rules as the hosted one. Everything here was read from staging on 2026-12-30:
// time limits per kind of visitor, UPDATE or DELETE without WHERE refused, a "postgres" who is NOT all-powerful ("supabase_admin" is), files that can't be deleted by SQL, language-aware sorting,
// and timers that write down how each run went. For that it starts its own small Postgres in a temp folder and throws it away afterwards; one that is already running is never touched. Still different: Postgres 16 here and 17 there, and this computer is faster.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ADMIN = "supabase_admin";
const quote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;

/** Starts the throwaway Postgres. psql(sql, { user, tx }) talks to it: as the all-powerful supabase_admin unless told otherwise. */
export function startPostgres({ osUser, port }) {
  const ask = (what) => spawnSync("pg_config", [what], { encoding: "utf8" }).stdout?.trim(); const bin = ask("--bindir");
  const place = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-pg-")); const data = path.join(place, "data"), log = path.join(place, "log"); let guard = "";
  const as = (command, args, options = {}) => osUser ? spawnSync("su", [osUser, "-c", [command, ...args].map(quote).join(" ")], { encoding: "utf8", maxBuffer: 1 << 28, ...options }) : spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28, ...options });
  const must = (run, what) => { if (run.status !== 0) throw new Error(`${what}: ${(run.stderr || String(run.error)).trim().split("\n").slice(-1)[0]}`); return run; };
  if (osUser) must(spawnSync("chown", [osUser, place], { encoding: "utf8" }), "the folder");
  const made = spawnSync("cc", ["-O2", "-fPIC", "-shared", `-I${ask("--includedir-server")}`, "-o", path.join(place, "no-where.so"), new URL("./no-where.c", import.meta.url).pathname], { encoding: "utf8" });
  if (made.status === 0) guard = path.join(place, "no-where.so"); else console.log(`NOTE  changes without WHERE are NOT refused here: the guard could not be built (it needs a C compiler and postgresql-server-dev).`);
  if (guard) fs.chmodSync(guard, 0o755);
  must(as(path.join(bin, "initdb"), ["-D", data, "-U", ADMIN, "-E", "UTF8", "--locale=C.UTF-8", "--locale-provider=icu", "--icu-locale=en-US", "--auth-local=trust", "--auth-host=scram-sha-256"]), "initdb");
  // Speed is the only thing that is better here on purpose: nothing has to survive a crash.
  must(as(path.join(bin, "pg_ctl"), ["-D", data, "-l", log, "-w", "-o", `-p ${port} -k ${place} -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c jit=off -c timezone=UTC -c shared_buffers=256MB -c shared_preload_libraries=pg_stat_statements`, "start"]), "Postgres did not start");
  const psql = (sql, { user = ADMIN, tx = false, database = "postgres" } = {}) => {
    const run = as("psql", ["-X", "-q", "-At", "-h", place, "-p", String(port), "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", ...(tx ? ["-1"] : []), "-f", "-"], { input: sql });
    if (run.status !== 0) throw new Error((run.stderr || "").split("\n").find((line) => /error|fatal/i.test(line)) || run.stderr || String(run.error));
    return run.stdout.trim();
  };
  const stop = () => { as(path.join(bin, "pg_ctl"), ["-D", data, "-m", "immediate", "stop"]); fs.rmSync(place, { recursive: true, force: true }); };
  return { psql, stop, place, guard };
}

/** Who exists, with the time limits and rights each has on staging. */
export const roles = (guard, password) => `
  create role postgres login createdb createrole bypassrls; alter role postgres set search_path = "$user", public, extensions;
  create role anon nologin noinherit; create role authenticated nologin noinherit; create role service_role nologin noinherit bypassrls; create role authenticator login noinherit password '${password}';
  create role supabase_storage_admin nologin noinherit; create role supabase_auth_admin nologin noinherit createrole;
  grant anon, authenticated, service_role to authenticator; grant anon, authenticated, service_role, authenticator to postgres with admin option; grant set on parameter "pgrst.db_pre_request" to postgres;
  alter role anon set statement_timeout = '3s'; alter role authenticated set statement_timeout = '8s'; alter role authenticator set statement_timeout = '8s'; alter role authenticator set lock_timeout = '8s';
  ${guard ? `alter role authenticator set session_preload_libraries = '${guard}';` : ""} alter system set statement_timeout = '120s'; select pg_reload_conf();
  alter database postgres owner to postgres; alter schema public owner to pg_database_owner; grant usage, create on schema public to postgres;`;

/** After stubs.sql, before the migrations, which then run as "postgres" like on staging. */
export const platform = `
  create table if not exists cron.job_run_details(jobid bigint, runid bigserial primary key, job_pid int, database text, username text, command text, status text, return_message text, start_time timestamptz, end_time timestamptz);
  create extension if not exists pg_stat_statements schema extensions; grant usage on schema extensions to anon, authenticated, service_role; grant usage, create on schema extensions to postgres;
  grant usage on schema auth, storage, cron, net, vault to postgres; grant usage on schema vault, net to service_role; grant usage on schema net to anon, authenticated;
  grant all on all tables in schema auth to postgres; grant all on all tables in schema storage to postgres, anon, authenticated, service_role;
  grant select on cron.job to postgres, authenticated, service_role; grant select, insert, update, delete on cron.job_run_details to postgres;
  grant select, delete on vault.secrets, vault.decrypted_secrets to postgres, service_role;
  alter table storage.objects owner to supabase_storage_admin; alter table storage.buckets owner to supabase_storage_admin; alter table storage.objects enable row level security; alter table storage.buckets enable row level security;
  grant supabase_storage_admin to postgres with inherit true;
  create unique index if not exists bucketid_objname on storage.objects(bucket_id, name);
  create or replace function storage.protect_delete() returns trigger language plpgsql as $f$ begin
    if coalesce(current_setting('storage.allow_delete_query', true), 'false') <> 'true' then
      raise exception 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' using errcode = '42501'; end if; return null; end $f$;
  create trigger protect_objects_delete before delete on storage.objects for each statement execute function storage.protect_delete();
  create trigger protect_buckets_delete before delete on storage.buckets for each statement execute function storage.protect_delete();`;

/** One run of a timer, as the owner, with its line in the history. Returns the error, or "". */
export function runTimer(psql, lit, { jobid, command }) {
  const line = (status, message) => psql(`insert into cron.job_run_details(jobid, database, username, command, status, return_message, start_time, end_time) values (${jobid}, current_database(), 'postgres', ${lit(command)}, '${status}', ${lit(message.slice(0, 500))}, now(), now());`);
  try { psql(`begin; ${command.replace(/;?\s*$/, ";")} commit;`, { user: "postgres" }); line("succeeded", "1 row"); return ""; }
  catch (error) { line("failed", error.message); return error.message; }
}
