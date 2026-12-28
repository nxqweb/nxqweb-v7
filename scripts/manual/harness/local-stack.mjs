// The whole back end on this computer, for walking through the app like a real person: every migration in a throwaway Postgres, the REAL PostgREST in front of it, a small stand-in
// for Supabase's login, file and key services, and the REAL server functions in Deno. Nothing leaves the computer. It is not staging: see "What it does not show" in scripts/manual/README.md.
//
//   PGRST=<path to a postgrest program> NXQ_LOCAL_PG_OS_USER=postgres node scripts/manual/harness/local-stack.mjs        (leave it running; Ctrl+C stops it and removes the database)
//   DRAFTS=1 also applies docs/drafts/migrations, all of them. PORT (default 54321) is the address the app and the walks use.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import { pretendCompany } from "./pretend-github-netlify.mjs";

const port = Number(process.env.PORT || 54321); const restPort = port + 1; let nextPort = port + 10;
const base = `http://127.0.0.1:${port}`;
const osUser = process.env.NXQ_LOCAL_PG_OS_USER || "";
const db = `nxq_walk_${crypto.randomBytes(3).toString("hex")}`;
const jwtSecret = crypto.randomBytes(32).toString("hex"); const dbPassword = crypto.randomBytes(12).toString("hex");
export const keys = { open: "sb_publishable_walk", server: `sb_${"secret"}_walk` }; // pretend keys of the new kind, only known to this stand-in
const quote = (value) => `'${String(value).replace(/'/g, "'\\''")}'`;
const lit = (value) => value === null || value === undefined ? "null" : `'${String(value).replace(/'/g, "''")}'`;

function psql(sql, { database = db, tx = false } = {}) {
  const flags = ["-X", "-q", "-At", "-d", database, "-v", "ON_ERROR_STOP=1", ...(tx ? ["-1"] : []), "-f", "-"];
  const run = osUser ? spawnSync("su", [osUser, "-c", ["psql", ...flags].map(quote).join(" ")], { input: sql, encoding: "utf8", maxBuffer: 1 << 28 }) : spawnSync("psql", flags, { input: sql, encoding: "utf8", maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error((run.stderr || "").split("\n").find((line) => /error|fatal/i.test(line)) || run.stderr || String(run.error));
  return run.stdout.trim();
}
const one = (sql) => { const text = psql(sql); return text ? JSON.parse(text) : null; };

// ---------- database
const children = [];
let gone = false;
function stop(code = 0) {
  if (gone) return; gone = true;
  for (const child of children) child.kill();
  try { psql(`select pg_terminate_backend(pid) from pg_stat_activity where datname='${db}';`, { database: "postgres" }); psql(`drop database if exists "${db}";`, { database: "postgres" }); } catch (error) { console.error(error.message); }
  process.exit(code);
}
process.on("SIGINT", () => stop()); process.on("SIGTERM", () => stop());

function build() {
  for (const [role, extra] of [["anon", ""], ["authenticated", ""], ["service_role", " bypassrls"], ["authenticator", " noinherit"]]) psql(`do $$ begin if not exists (select 1 from pg_roles where rolname='${role}') then create role ${role} nologin${extra}; end if; end $$;`, { database: "postgres" });
  psql(`alter role authenticator login password '${dbPassword}'; grant anon, authenticated, service_role to authenticator;`, { database: "postgres" });
  psql("alter role authenticator reset pgrst.db_pre_request;", { database: "postgres" }); // a setting of the whole server: a run with the drafts (draft 63) leaves it behind and then nobody can sign in
  psql(`create database "${db}";`, { database: "postgres" });
  psql(fs.readFileSync("scripts/sql/local-full-schema/stubs.sql", "utf8"), { tx: true });
  // The timers: kept in a list here, and run by hand with /walk/tick.
  psql(`create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$ delete from cron.job where jobname = $1; insert into cron.job(jobname, schedule, command) values ($1, $2, $3) returning jobid $$;
    create or replace function cron.unschedule(job_name text) returns boolean language sql as $$ delete from cron.job where jobname = $1; select true $$;`);
  const folders = ["supabase/migrations", ...(process.env.DRAFTS === "1" ? ["docs/drafts/migrations"] : [])];
  for (const folder of folders) for (const file of fs.readdirSync(folder).filter((name) => name.endsWith(".sql") && !name.endsWith(".test.sql")).sort()) {
    let sql = fs.readFileSync(`${folder}/${file}`, "utf8").replace(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?(pg_cron|supabase_vault|pg_net)"?[^;]*;/gi, "select 1;");
    if (file.startsWith("197_")) sql = `select vault.create_secret('https://disposable-local-placeholder.supabase.co/functions/v1/provision-project-infrastructure','nxq_automation_edge_url','walk');\nselect vault.create_secret('walk-worker','nxq_automation_worker_token','walk');\n${sql}`;
    try { psql(sql, { tx: true }); } catch (error) { throw new Error(`${file}: ${error.message}`); }
  }
  psql(`select vault.create_secret('https://disposable-local-placeholder.supabase.co/functions/v1','nxq_runtime_function_base_url','walk') where not exists (select 1 from vault.secrets where name = 'nxq_runtime_function_base_url');`);
  psql(`update vault.secrets set secret = replace(secret, 'https://disposable-local-placeholder.supabase.co', '${base}');`);
  // PostgREST hands over the login as one JSON setting, like the hosted database; the stand-ins of the schema test read the older single settings.
  psql(`create or replace function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    create or replace function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), auth.jwt()->>'sub')::uuid $$;
    create or replace function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), auth.jwt()->>'role') $$;
    create table if not exists net._http_response(id bigint, status_code int, content_type text, headers jsonb, content text, timed_out boolean, error_msg text, created timestamptz default now());
    create table if not exists net.sent(id bigserial primary key, url text, body jsonb, headers jsonb, at timestamptz default now());
    create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint language sql security definer as $$ insert into net.sent(url, body, headers) values (url, body, headers) returning id $$;`);
}

// ---------- logins
const b64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
export function sign(claims) { const head = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 7200, iat: Math.floor(Date.now() / 1000), ...claims })}`; return `${head}.${crypto.createHmac("sha256", jwtSecret).update(head).digest("base64url")}`; }
function read(token) { const [head, body, seal] = String(token || "").split("."); if (!seal || crypto.createHmac("sha256", jwtSecret).update(`${head}.${body}`).digest("base64url") !== seal) return null; const claims = JSON.parse(Buffer.from(body, "base64url").toString()); return claims.exp > Date.now() / 1000 ? claims : null; }
const roleTokens = () => ({ [keys.open]: sign({ role: "anon" }), [keys.server]: sign({ role: "service_role" }) });
const userRow = (where) => one(`select to_json(u) from auth.users u where ${where} limit 1;`);
const userOut = (row) => ({ id: row.id, aud: "authenticated", role: "authenticated", email: row.email, email_confirmed_at: row.email_confirmed_at, created_at: row.created_at, updated_at: row.updated_at, app_metadata: { provider: "email", ...row.raw_app_meta_data }, user_metadata: row.raw_user_meta_data || {}, identities: [{ id: row.id, provider: "email" }], factors: [] });
function session(row) {
  psql(`update auth.users set last_sign_in_at = now() where id = '${row.id}';`);
  const user = userOut(row); const access = sign({ sub: row.id, role: "authenticated", email: row.email, aal: "aal1", session_id: crypto.randomUUID(), app_metadata: user.app_metadata, user_metadata: user.user_metadata, amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] });
  return { access_token: access, token_type: "bearer", expires_in: 7200, expires_at: Math.floor(Date.now() / 1000) + 7200, refresh_token: `r.${row.id}`, user };
}
const scramble = (password) => crypto.createHash("sha256").update(`walk${password}`).digest("hex");
function auth(method, where, query, body, claims) {
  const bad = (status, code, msg) => [status, { code: status, error_code: code, msg }];
  if (where === "signup") {
    if (userRow(`lower(email) = lower(${lit(body.email)})`)) return bad(422, "user_already_exists", "User already registered");
    try { psql(`insert into auth.users(aud, role, email, raw_user_meta_data, encrypted_password, email_confirmed_at) values ('authenticated','authenticated',lower(${lit(body.email)}),${lit(JSON.stringify(body.data || {}))}::jsonb,'${scramble(body.password)}',now());`); }
    catch (error) { console.log(`signup refused by the database: ${error.message}`); return bad(500, "unexpected_failure", "Database error saving new user"); }
    return [200, session(userRow(`lower(email) = lower(${lit(body.email)})`))];
  }
  if (where === "token") {
    const row = query.get("grant_type") === "refresh_token" ? userRow(`id::text = ${lit(String(body.refresh_token || "").slice(2))}`) : userRow(`lower(email) = lower(${lit(body.email)}) and encrypted_password = '${scramble(body.password)}'`);
    return row ? [200, session(row)] : bad(400, "invalid_credentials", "Invalid login credentials");
  }
  if (where === "logout" || where === "recover" || where === "resend") return [where === "logout" ? 204 : 200, {}];
  if (where.startsWith("admin/users")) { // server functions only
    if (claims?.role !== "service_role") return bad(403, "not_admin", "User not allowed");
    const id = where.split("/")[2]; const row = id && userRow(`id::text = ${lit(id)}`); if (!row) return bad(404, "user_not_found", "User not found");
    if (method === "DELETE") { psql(`delete from auth.users where id = '${row.id}';`); return [200, {}]; }
    return [200, userOut(row)];
  }
  if (where === "user") {
    const row = claims?.sub && userRow(`id = '${claims.sub}'`); if (!row) return bad(403, "bad_jwt", "invalid claim: missing sub claim");
    if (method === "PUT") { psql(`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data,'{}'::jsonb) || ${lit(JSON.stringify(body.data || {}))}::jsonb${body.password ? `, encrypted_password = '${scramble(body.password)}'` : ""}${body.email ? `, email = lower(${lit(body.email)})` : ""}, updated_at = now() where id = '${row.id}';`); return [200, userOut(userRow(`id = '${row.id}'`))]; }
    return [200, userOut(row)];
  }
  return bad(404, "not_found", `the stand-in has no ${where}`);
}

// ---------- the pretend outside world, and the timers
const outside = pretendCompany({ sourceRepo: "pretend/source", sourceFolder: "." });
const appKey = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } }).privateKey;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "walk-")); process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));
// Every function starts through this small file: its calls to GitHub, Netlify and client websites come back here, every other address outside this computer is refused by Deno.
fs.writeFileSync(path.join(scratch, "start.ts"), `const real = globalThis.fetch;
globalThis.fetch = (input, init) => { const url = new URL(input instanceof Request ? input.url : String(input)); if (url.hostname === "127.0.0.1") return real(input, init); if (url.hostname === "backend.walk") return real("${base}" + url.pathname, init); const to = "${base}/outside/" + url.hostname + url.pathname + url.search; return real(input instanceof Request ? new Request(to, input) : to, init); };
Deno.resolveDns = (async (_name: string, type: string) => type === "A" ? ["203.0.114.10"] : []) as typeof Deno.resolveDns;
await import(Deno.args[0]);\n`);
async function tick() {
  const done = [];
  psql("update public.automation_jobs set run_after = now() - interval '1 second' where status in ('queued', 'retry') and run_after > now();"); // nobody waits here
  for (const { jobname, command } of one("select coalesce(json_agg(json_build_object('jobname', jobname, 'command', command) order by jobid), '[]') from cron.job where active;")) { try { psql(`begin; ${command.replace(/;?\s*$/, ";")} commit;`); } catch (error) { problems.push({ status: 500, what: `timer ${jobname}`, answer: error.message }); } }
  for (const sent of one("with gone as (delete from net.sent returning *) select coalesce(json_agg(g order by id), '[]') from gone g;")) {
    const answer = await fetch(sent.url, { method: "POST", headers: sent.headers, body: JSON.stringify(sent.body) }); const text = await answer.text(); if (!/"claimed":false/.test(text)) done.push(`${sent.url.split("/").pop()} ${answer.status} ${text.slice(0, 300)}`);
  }
  return done;
}

// ---------- server functions, started the first time each is called
const running = new Map();
const noJwt = new Set([...fs.readFileSync("supabase/config.toml", "utf8").matchAll(/\[functions\.([a-z-]+)\]\s*verify_jwt = false/g)].map((match) => match[1]));
const settings = { ...(process.env.FUNCTION_SETTINGS ? JSON.parse(process.env.FUNCTION_SETTINGS) : {}) };
async function startFunction(name) {
  const at = nextPort++; let log = "";
  const child = spawn(path.resolve("node_modules/.bin/deno"), ["run", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", "--allow-sys", "--allow-net=127.0.0.1", path.join(scratch, "start.ts"), `file://${path.resolve("supabase/functions", name, "index.ts")}`], {
    env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_NO_UPDATE_CHECK: "1", DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${at}`, SUPABASE_URL: base, SUPABASE_SECRET_KEYS: JSON.stringify({ default: keys.server }), SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: keys.open }),
      NXQ_AUTOMATION_WORKER_TOKEN: "walk-worker", NXQ_RUNTIME_ENVIRONMENT: "staging", NXQ_LEAD_FINGERPRINT_SALT: "walk", NXQ_ALLOWED_ORIGINS: "http://127.0.0.1:5199",
      GITHUB_APP_ID: "1", GITHUB_APP_INSTALLATION_ID: "1", GITHUB_APP_PRIVATE_KEY: appKey, GITHUB_REPOSITORY_OWNER: "pretend", NXQ_BUSINESS_TEMPLATE_OWNER: "pretend", NXQ_BUSINESS_TEMPLATE_REPO: "template", GITHUB_TEMPLATE_OWNER: "pretend", GITHUB_TEMPLATE_REPO: "store-template",
      NXQ_AUTOMATION_SOURCE_OWNER: "pretend", NXQ_AUTOMATION_SOURCE_REPO: "source", NXQ_AUTOMATION_SOURCE_REF: "main", NETLIFY_ACCESS_TOKEN: "pretend", NETLIFY_GITHUB_INSTALLATION_ID: "1", PUBLIC_SUPABASE_URL: base, PUBLIC_SUPABASE_ANON_KEY: keys.open,
      NXQ_BUILD_PLAN_AI_ADAPTER_URL: `https://backend.walk/functions/v1/generate-business-build-plan`, NXQ_BUILD_PLAN_AI_ADAPTER_TOKEN: "walk-adapter", NXQ_PUBLIC_LEAD_ENDPOINT: `${base}/functions/v1/ingest-business-lead`, NXQ_PUBLIC_ANALYTICS_ENDPOINT: `${base}/functions/v1/ingest-business-analytics`, NXQ_CHECKOUT_RETURN_BASE_URL: "http://127.0.0.1:5199", ...settings } });
  children.push(child); child.on("exit", () => running.delete(name)); // stop one by hand and the next call starts it again, with the newest code
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { log += chunk; if (!/Listening/.test(String(chunk))) console.log(`[${name}] ${String(chunk).trim().slice(0, 600)}`); });
  for (let tries = 0; tries < 200; tries += 1) { try { await fetch(`http://127.0.0.1:${at}`, { method: "OPTIONS" }); return at; } catch { await new Promise((resolve) => setTimeout(resolve, 100)); } }
  throw new Error(`${name} did not start: ${log.slice(0, 500)}`);
}

// ---------- the front door
const files = new Map();
const problems = []; // everything the database or a function refused, for the walk to look at: GET /walk/problems
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
async function pass(req, res, target, headers, body) {
  const answer = await fetch(target, { method: req.method, headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : body, redirect: "manual" });
  const data = Buffer.from(await answer.arrayBuffer()); const out = { ...cors };
  for (const name of ["content-type", "content-range", "location", ...Object.keys(cors)]) if (answer.headers.get(name)) out[name] = answer.headers.get(name);
  res.writeHead(answer.status, out); res.end(data); return [answer.status, data.toString("utf8")];
}
const server = http.createServer((req, res) => {
  const parts = []; req.on("data", (chunk) => parts.push(chunk)); req.on("end", async () => {
    const url = new URL(req.url, base); const body = Buffer.concat(parts); const [, area, , ...rest] = url.pathname.split("/"); const where = rest.join("/");
    const answer = (status, data, more = {}) => { res.writeHead(status, { ...cors, "content-type": "application/json", ...more }); res.end(status === 204 ? undefined : Buffer.isBuffer(data) ? data : JSON.stringify(data)); };
    const json = () => { try { return JSON.parse(body.toString("utf8") || "{}"); } catch { return {}; } };
    try {
      if (req.method === "OPTIONS" && area !== "functions") return answer(204);
      if (area === "walk") {
        if (url.pathname === "/walk/problems") return answer(200, problems.splice(0));
        if (url.pathname === "/walk/sql") return answer(200, psql(json().sql)); // the walk plays the clock and the outside world with it
        if (url.pathname === "/walk/tick") return answer(200, await tick()); // every timer once, and what it sent to the server functions
        if (url.pathname === "/walk/keys") return answer(200, keys);
      }
      if (area === "outside") { // what the server functions reach outside: GitHub, Netlify, a client's website
        const [host, ...parts] = url.pathname.slice("/outside/".length).split("/"); const place = `/${parts.join("/")}`;
        if (host === "api.github.com" || host === "api.netlify.com") { const [status, data] = outside[host === "api.github.com" ? "github" : "netlify"](req.method, place, url.searchParams, json()); if (status >= 400 && status !== 404) problems.push({ status, what: `${host} ${req.method} ${place}`, answer: JSON.stringify(data) }); return answer(status, data); }
        const found = outside.page(host, place); if (!found) { problems.push({ status: 502, what: `nothing pretends to be ${host}` }); return answer(502, { message: "no such host" }); }
        const kinds = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".xml": "application/xml", ".txt": "text/plain", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png" };
        return answer(found.missing ? 404 : 200, found.data, { "content-type": kinds[path.extname(found.file)] || "application/octet-stream" });
      }
      // The gateway's documented rule for the new keys: the key decides the role unless a real login comes along; two different keys are refused.
      const key = req.headers.apikey || url.searchParams.get("apikey") || ""; let token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (token.startsWith("sb_") && key && token !== key) return answer(401, { message: "Invalid API key" });
      if (area !== "functions" && !url.pathname.includes("/object/public/") && !url.pathname.includes("/object/sign") && !roleTokens()[key || token]) return answer(401, { message: "Invalid API key" });
      if (!token || token.startsWith("sb_")) token = roleTokens()[key || token] || "";
      const claims = read(token);
      if (area === "auth") { const [status, data] = auth(req.method, where, url.searchParams, json(), claims); return answer(status, data); }
      if (area === "rest") {
        const headers = { authorization: `Bearer ${token}` }; for (const name of ["accept", "content-type", "prefer", "range", "range-unit", "accept-profile", "content-profile"]) if (req.headers[name]) headers[name] = req.headers[name];
        const [status, text] = await pass(req, res, `http://127.0.0.1:${restPort}/${where}${url.search}`, headers, body);
        if (status >= 400) problems.push({ status, what: `${req.method} ${where}`, sent: body.toString("utf8").slice(0, 300), answer: text.slice(0, 500), who: claims?.email || claims?.role });
        return;
      }
      if (area === "functions") {
        const name = rest[0];
        if (!fs.existsSync(`supabase/functions/${name}/index.ts`)) { problems.push({ status: 404, what: `function ${name}` }); return answer(404, { code: "NOT_FOUND", message: "Requested function was not found" }); }
        if (req.method !== "OPTIONS" && !noJwt.has(name) && !claims) return answer(401, { code: 401, message: "Invalid JWT" });
        if (!running.has(name)) running.set(name, startFunction(name));
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([header]) => !["host", "connection", "content-length", "transfer-encoding"].includes(header)));
        const [status, text] = await pass(req, res, `http://127.0.0.1:${await running.get(name)}/${rest.slice(1).join("/")}${url.search}`, headers, body);
        if (status >= 400) problems.push({ status, what: `function ${name}`, sent: body.toString("utf8").slice(0, 300), answer: text.slice(0, 500), who: claims?.email });
        return;
      }
      if (area === "storage" && rest[0] === "object") {
        const signed = rest[1] === "sign"; const place = (["public", "sign", "authenticated"].includes(rest[1]) ? rest.slice(2) : rest.slice(1)).map(decodeURIComponent); const [bucket, ...names] = place; const name = names.join("/"); const id = `${bucket}/${name}`;
        if (req.method === "POST" && signed && !name) return answer(200, (json().paths || []).map((path) => files.has(`${bucket}/${path}`) ? { path, error: null, signedURL: `/object/sign/${bucket}/${path}?token=walk` } : { path, error: "Either the object does not exist or you do not have access to it", signedURL: null }));
        if (req.method === "POST" && signed) return files.has(id) ? answer(200, { signedURL: `/object/sign/${id}?token=walk` }) : answer(400, { statusCode: "404", error: "not_found", message: "Object not found" });
        if (req.method === "GET") { const file = files.get(id); return file ? answer(200, file.data, { "content-type": file.type }) : answer(400, { message: "Object not found" }); }
        if (req.method === "DELETE") { const list = json().prefixes || [name]; for (const item of list) { files.delete(`${bucket}/${item}`); psql(`delete from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(item)};`); } return answer(200, list.map((item) => ({ name: item }))); }
        // The rules for who may store what live in the database, so the row is written there as that person.
        const type = req.headers["content-type"] || ""; let data = body; let kind = type;
        if (type.startsWith("multipart/")) { const form = await new Response(body, { headers: { "content-type": type } }).formData(); const file = [...form.values()].find((value) => typeof value !== "string"); data = Buffer.from(await file.arrayBuffer()); kind = file.type; }
        try { psql(`begin; set local role ${claims?.role || "anon"}; select set_config('request.jwt.claims', ${lit(JSON.stringify(claims || {}))}, true); insert into storage.objects(bucket_id, name, owner, metadata) values (${lit(bucket)}, ${lit(name)}, ${claims?.sub ? `'${claims.sub}'` : "null"}, ${lit(JSON.stringify({ size: data.length, mimetype: kind }))}::jsonb); commit;`); }
        catch (error) { problems.push({ status: 400, what: `file ${id}`, answer: error.message, who: claims?.email }); return answer(400, { statusCode: "403", error: "Unauthorized", message: error.message }); }
        files.set(id, { data, type: kind }); return answer(200, { Key: id, Id: crypto.randomUUID() });
      }
      return answer(404, { message: "not in this stand-in" });
    } catch (error) { console.error(error); problems.push({ status: 500, what: url.pathname, answer: error.message }); return res.headersSent ? res.end() : answer(500, { message: error.message }); }
  });
});

try { build(); } catch (error) { console.error(`The database could not be built: ${error.message}`); stop(1); }
const rest = spawn(process.env.PGRST || "postgrest", [], { env: { PGRST_DB_URI: `postgres://authenticator:${dbPassword}@127.0.0.1:${process.env.PGPORT || 5432}/${db}`, PGRST_DB_SCHEMAS: "public", PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: jwtSecret, PGRST_SERVER_PORT: String(restPort), PGRST_SERVER_HOST: "127.0.0.1", PGRST_DB_EXTRA_SEARCH_PATH: "public, extensions", PGRST_DB_MAX_ROWS: "1000", PGRST_LOG_LEVEL: "error" } });
rest.stderr.on("data", (chunk) => { if (/error|fatal/i.test(chunk)) console.log(`[postgrest] ${String(chunk).trim()}`); }); rest.on("exit", (code) => { if (!gone) { console.error(`PostgREST stopped (${code})`); stop(1); } });
children.push(rest);
for (let tries = 0; tries < 100; tries += 1) { try { if ((await fetch(`http://127.0.0.1:${restPort}/`)).status < 500) break; } catch { /* not up yet */ } await new Promise((resolve) => setTimeout(resolve, 200)); }
server.listen(port, "127.0.0.1", () => console.log(`READY ${base} database ${db} key ${keys.open}`));
