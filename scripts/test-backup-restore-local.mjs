// The nightly backup all the way round, on this computer only: build a database from every migration, fill it with made-up clients, run the REAL function in Deno
// against it with a pretend storage account and pretend file storage, open the backup, load it into a second empty database, and compare every row of every table.
// This proves the code. It says nothing about the real backup account: that needs its own restore once it is switched on.
// Usage: pg_ctlcluster 16 main start; NXQ_LOCAL_PG_OS_USER=postgres node scripts/test-backup-restore-local.mjs     (needs a local PostgreSQL superuser)
import { generateKeyPairSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import postgres from "postgres";
import { backupStore, readPrivateKey } from "../supabase/functions/_shared/backup-core.mjs";
import { checkBackup, openBackup, restoreDatabase, restoreFiles } from "./backup/restore-backup.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const refuses = async (work, words) => { try { await work(); return "it went through"; } catch (error) { return error.message.includes(words) ? "" : error.message; } };
const osUser = process.env.NXQ_LOCAL_PG_OS_USER || "";
function psql(sql, db = "postgres") {
  const flags = ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", "-"];
  const run = osUser && process.getuid?.() === 0 ? spawnSync("su", [osUser, "-c", `psql ${flags.join(" ")}`], { input: sql, encoding: "utf8" }) : spawnSync("psql", flags, { input: sql, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr.slice(0, 600)); return run.stdout;
}

console.log("Building a database from every migration (about 30 seconds)...");
const built = spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_KEEP_DB: "1" }, maxBuffer: 64 * 1024 * 1024 });
const kept = /^KEPT (\S+) (\S*)$/m.exec(built.stdout);
if (!kept) { console.error(built.stdout.split("\n").filter((line) => line.startsWith("FAIL")).join("\n") || built.stderr); process.exit(2); }
const [, source, roles] = kept; const target = `${source}_back`; const login = `nxq_backup_${randomBytes(4).toString("hex")}`; const password = randomBytes(16).toString("hex");
const connect = (db) => postgres({ host: "127.0.0.1", port: Number(process.env.PGPORT || 5432), database: db, username: login, password, max: 1, onnotice: () => {} });
let server; let deno; const open = [];

try {
  psql(`create role ${login} login superuser password '${password}'; create database "${target}" template "${source}";`);
  // The wall test already knows how to put a made-up row for two clients in every table. Its rows ignore the value rules, so those rules go in the second database as well.
  const fill = fs.readFileSync("scripts/sql/local-full-schema/regression/tenant_walls.test.sql", "utf8").split("set local session_replication_role = origin;")[0];
  psql(`${fill}\ncommit;`, source);
  psql(`do $$ declare r record; begin for r in select conrelid::regclass as tbl, conname from pg_constraint where contype = 'c' and connamespace = 'public'::regnamespace loop execute format('alter table %s drop constraint %I', r.tbl, r.conname); end loop; end $$;`, target);
  psql(`set session_replication_role = replica;
    update public.clients set notes = E'tab\\there, line\\nbreak, back\\\\slash, "quotes", \\\\. and ' || chr(33457) || chr(128293), business_name = '' where auth_user_id = 'aaaaaaaa-0000-0000-0000-0000000000a1';
    insert into public.client_messages select (jsonb_populate_record(m, jsonb_build_object('id', gen_random_uuid()))).* from public.client_messages m, generate_series(1, 60000);
    insert into storage.objects(bucket_id, name, metadata) values ('client-files', 'c1/Tax papers & more.pdf', '{"size": 300000, "eTag": "one", "mimetype": "application/pdf", "cacheControl": "no-cache"}'), ('commerce-product-images', 'c2/candle.png', '{"size": 5, "eTag": "two", "mimetype": "image/png"}');
    select setval(c.oid::regclass, 4242) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S';`, source);

  // Pretend storage account and pretend project, on this computer only
  const files = { "client-files/c1/Tax papers & more.pdf": randomBytes(300000), "commerce-product-images/c2/candle.png": Buffer.from("flame") };
  const stored = new Map(); const notes = []; const uploads = new Map(); let broken = ""; const seenByStorage = [];
  server = http.createServer((req, res) => {
    const body = []; req.on("data", (chunk) => body.push(chunk)); req.on("end", () => {
      const url = new URL(req.url, "http://127.0.0.1"); const bytes = Buffer.concat(body); const answer = (status, data = "") => { res.writeHead(status); res.end(data); };
      if (url.pathname.startsWith("/bucket")) {
        if (!/^AWS4-HMAC-SHA256 Credential=test-id\//.test(req.headers.authorization || "")) return answer(403);
        const name = decodeURIComponent(url.pathname.slice(8)); seenByStorage.push(name, bytes);
        if (req.method === "PUT") { if (broken && name.includes(broken)) return answer(403); stored.set(name, bytes); return answer(200); }
        if (name) return stored.has(name) ? answer(200, stored.get(name)) : answer(404);
        return answer(200, `<IsTruncated>false</IsTruncated>${[...stored.keys()].filter((key) => key.startsWith(url.searchParams.get("prefix"))).map((key) => `<Key>${key}</Key>`).join("")}`);
      }
      if (url.pathname === "/rest/v1/rpc/record_worker_heartbeat") { notes.push(JSON.parse(bytes)); return answer(204); }
      const file = decodeURIComponent(url.pathname.replace("/storage/v1/object/", ""));
      if (req.method === "POST") { uploads.set(file, { bytes, type: req.headers["content-type"], cache: req.headers["cache-control"] }); return answer(200, "{}"); }
      return files[file] ? answer(200, files[file]) : answer(404);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`; const port = server.address().port + 1 > 65000 ? 20001 : server.address().port + 1;
  const owner = generateKeyPairSync("rsa", { modulusLength: 3072, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  const start = async (extra) => {
    deno?.kill(); let log = "";
    deno = spawn(path.resolve("node_modules/.bin/deno"), ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", "--allow-sys", "--allow-net=127.0.0.1", "supabase/functions/run-nightly-backup/index.ts"],
      { env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_NO_UPDATE_CHECK: "1", DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, NXQ_AUTOMATION_WORKER_TOKEN: "worker", SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_DB_URL: `postgres://${login}:${password}@127.0.0.1:${process.env.PGPORT || 5432}/${source}`, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [deno.stdout, deno.stderr]) stream.on("data", (chunk) => { log += chunk; });
    for (let tries = 0; tries < 100; tries += 1) { try { await fetch(`http://127.0.0.1:${port}`); return; } catch { await new Promise((resolve) => setTimeout(resolve, 100)); } }
    throw new Error(`The function did not start: ${log.slice(0, 600)}`);
  };
  const call = async (token = "worker") => { const answer = await fetch(`http://127.0.0.1:${port}`, { method: "POST", headers: { "x-nxq-worker-token": token } }); return { status: answer.status, ...(await answer.json()) }; };

  await start({});
  check("a stranger is turned away", (await call("wrong")).status === 401);
  const asleep = await call();
  check("without its settings it sleeps and touches nothing", asleep.status === 503 && asleep.configured === false && seenByStorage.length === 0 && notes.length === 0);

  await start({ NXQ_BACKUP_S3_ENDPOINT: base, NXQ_BACKUP_S3_BUCKET: "bucket", NXQ_BACKUP_S3_KEY_ID: "test-id", NXQ_BACKUP_S3_SECRET: "test-secret", NXQ_BACKUP_PUBLIC_KEY: owner.publicKey });
  broken = "part-";
  const failed = await call();
  check("when the storage refuses, it says so and leaves no half backup behind", failed.status === 500 && /answered 403/.test(failed.error) && ![...stored.keys()].some((name) => name.endsWith("manifest")) && notes.at(-1).target_status === "error", JSON.stringify(failed));
  broken = "files/";
  const partly = await call();
  check("files that cannot be copied never stop the database backup", partly.ok && partly.database === "saved" && partly.files_failed === 2 && !partly.complete && notes.at(-1).target_status === "degraded", JSON.stringify(partly));
  broken = "";
  const done = await call();
  check("the next call finishes the files and leaves the saved database alone", done.ok && done.database === "already_saved" && done.files_saved === 2 && done.complete && notes.at(-1).target_status === "healthy", JSON.stringify(done));
  const before = stored.size; const extra = await call();
  check("one more call saves nothing twice", extra.files_saved === 0 && stored.size === before);
  check("the storage account sees no names and nothing readable", !seenByStorage.some((item) => /Tax|synthetic|candle|Wall Test/.test(typeof item === "string" ? item : item.toString("latin1"))));

  const store = backupStore({ endpoint: base, bucket: "bucket", keyId: "test-id", secret: "test-secret" });
  const backup = await openBackup({ store, privateKey: await readPrivateKey(owner.privateKey), date: done.date });
  const seen = await checkBackup(backup, store);
  check(`the backup opens whole (${seen.tables} tables, ${seen.rows} rows, ${seen.files} files, ${backup.manifest.parts} parts)`, seen.rows === partly.rows && seen.rows > 60000 && seen.tables > 200 && seen.files === 2 && !seen.missing.length && backup.manifest.parts > 1);

  const from = connect(source); const into = connect(target); open.push(from, into);
  const wrong = structuredClone(backup.manifest); wrong.tables[5].columns.push("a_column_from_the_future");
  check("a database built from other updates is refused before anything changes", (await refuses(() => restoreDatabase({ ...backup, manifest: wrong }, into), "a_column_from_the_future")) === "");
  await restoreDatabase(backup, into);
  const print = async (sql, name) => { const [row] = await sql.unsafe(`select count(*)::int as rows, md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) as print from ${name} t`); return `${row.rows}:${row.print}`; };
  const different = [];
  for (const table of backup.manifest.tables) { const name = `"${table.schema}"."${table.table}"`; if (await print(from, name) !== await print(into, name)) different.push(name); }
  check("every row of every table is the same in the new database", different.length === 0, different.join(", "));
  const missed = (await from`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> all(${backup.manifest.tables.filter((table) => table.schema === "public").map((table) => table.table)})`).map((row) => row.relname).sort();
  check("only the two logs are left out", missed.join() === Object.keys(backup.manifest.left_out).sort().join(), missed.join());
  const counters = async (sql) => JSON.stringify(await sql`select sequencename, last_value from pg_sequences where schemaname = 'public' and last_value is not null and sequencename <> all(${["automation_audit_log_id_seq", "nxq_provider_health_events_id_seq"]}) order by 1`);
  check("the counters go on where they were", await counters(from) === await counters(into));
  const links = await into`select conrelid::regclass::text as tbl from pg_constraint where contype = 'f' and not convalidated and connamespace = 'public'::regnamespace`;
  check("the links between tables are still switched on", links.length === 0);
  check("a database with accounts in it is refused", (await refuses(() => restoreDatabase(backup, into), "already has accounts")) === "");
  await restoreFiles(backup, { url: base, serviceKey: "service" });
  check("the files come back the same, with their type", Object.entries(files).every(([name, bytes]) => uploads.get(name)?.bytes.equals(bytes)) && uploads.get("client-files/c1/Tax papers & more.pdf").type === "application/pdf");
} catch (error) { check("the test ran to the end", false, error.stack); } finally {
  deno?.kill(); server?.closeAllConnections(); server?.close();
  for (const sql of open) await sql.end({ timeout: 2 });
  psql(`select pg_terminate_backend(pid) from pg_stat_activity where datname in ('${source}', '${target}') and pid <> pg_backend_pid();`);
  psql(`drop database if exists "${target}" with (force);\ndrop database if exists "${source}" with (force);\ndrop role if exists ${login};${roles.split(",").filter(Boolean).map((role) => `\ndrop role if exists ${role};`).join("")}`);
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nThe backup comes back whole.");
process.exit(failures ? 1 : 0);
