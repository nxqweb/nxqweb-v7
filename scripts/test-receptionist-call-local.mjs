// Pretend calls the whole way, on this computer only: the REAL server function in Deno, the REAL database rules (every migration plus the drafts), and a made-up phone company
// that signs its events the way the real one does. From ringing to an appointment on the client's calendar. No phone, no AI, no key, no network.
// This proves our side. What only a real call can prove is listed in docs/drafts/functions/receptionist-call-webhook/README.md.
// Usage: pg_ctlcluster 16 main start; NXQ_LOCAL_PG_OS_USER=postgres node scripts/test-receptionist-call-local.mjs     (needs a local PostgreSQL superuser)
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import ICAL from "ical.js";
import postgres from "postgres";
import { busyFromFile } from "../docs/drafts/functions/calendar-connect/busy.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const osUser = process.env.NXQ_LOCAL_PG_OS_USER || "";
function psql(sql, db = "postgres") {
  const flags = ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", "-"];
  const run = osUser && process.getuid?.() === 0 ? spawnSync("su", [osUser, "-c", `psql ${flags.join(" ")}`], { input: sql, encoding: "utf8" }) : spawnSync("psql", flags, { input: sql, encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr.slice(0, 600)); return run.stdout;
}

console.log("Building a database from every migration and draft (about 40 seconds)...");
const built = spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_KEEP_DB: "1" }, maxBuffer: 64 * 1024 * 1024 });
const kept = /^KEPT (\S+) (\S*)$/m.exec(built.stdout);
if (!kept) { console.error(built.stdout.split("\n").filter((line) => line.startsWith("FAIL")).join("\n") || built.stderr); process.exit(2); }
const [, database, roles] = kept; const login = `nxq_calls_${randomBytes(4).toString("hex")}`; const password = randomBytes(16).toString("hex");
const OWNER = "ffffffff-0000-0000-0000-0000000090a1"; const CLIENT = "ffffffff-0000-0000-0000-0000000090b1";
const NUMBER = "+15560009001"; const SHOP_PHONE = "+15560009002"; const CALLER = "+15557770123";
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "calls-"));
let server; let deno; let sql;

try {
  psql(`create role ${login} login superuser password '${password}';`);
  sql = postgres({ host: "127.0.0.1", port: Number(process.env.PGPORT || 5432), database, username: login, password, max: 4, onnotice: () => {} });
  await sql.unsafe(`insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
    ('${OWNER}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','calls-owner@synthetic.invalid','',now(),'{}','{}'),
    ('${CLIENT}','00000000-0000-0000-0000-000000000000','authenticated','authenticated','calls-client@synthetic.invalid','',now(),'{}','{"business_name":"Bright Pipe","product_family_slug":"business"}')`);
  await sql.unsafe(`insert into public.owner_users(auth_user_id) values ('${OWNER}')`);
  const [{ id: clientId }] = await sql`select id from public.clients where auth_user_id = ${CLIENT}`;

  // Runs work as a signed-in person, with that person's own rights.
  const asUser = (user, role, work) => sql.begin(async (tx) => {
    const claims = JSON.stringify({ sub: user, role, aal: "aal2" });
    await tx`select set_config('request.jwt.claims', ${claims}, true), set_config('request.jwt.claim.sub', ${user ?? ""}, true), set_config('request.jwt.claim.role', ${role}, true)`;
    await tx.unsafe(`set local role ${role}`);
    return await work(tx);
  });
  await sql.begin(async (tx) => { await tx`select set_config('request.jwt.claim.role', 'service_role', true)`; await tx`update public.clients set status = 'active', billing_status = 'active' where id = ${clientId}`; });
  const client = (text, ...values) => asUser(CLIENT, "authenticated", (tx) => tx.unsafe(text, values));
  const owner = (text, ...values) => asUser(OWNER, "authenticated", (tx) => tx.unsafe(text, values));

  // ---------- a small stand-in for the database's web door, enough for this one function ----------
  const name = (word) => { if (!/^[a-z_]+$/.test(word)) throw new Error(`odd name ${word}`); return `"${word}"`; };
  const signatures = new Map();
  async function rest(req, url, body) {
    const token = (req.headers.authorization || "").replace(/^Bearer /, "");
    const [user, role] = token === "service" ? [null, "service_role"] : token === "owner-login" ? [OWNER, "authenticated"] : token === "client-login" ? [CLIENT, "authenticated"] : [null, "anon"];
    return await asUser(user, role, async (tx) => {
      const [, kind, fn] = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/);
      if (kind) {
        if (!signatures.has(fn)) signatures.set(fn, await sql`select a.name, format_type(t.oid, null) as type from pg_proc p, unnest(p.proargnames[1:p.pronargs], p.proargtypes::oid[]) a(name, oid) join pg_type t on t.oid = a.oid where p.pronamespace = 'public'::regnamespace and p.proname = ${fn}`);
        const args = JSON.parse(body || "{}"); const types = Object.fromEntries(signatures.get(fn).map((row) => [row.name, row.type])); const keys = Object.keys(args);
        const values = keys.map((key) => (args[key] !== null && typeof args[key] === "object" ? JSON.stringify(args[key]) : args[key] === null ? null : String(args[key])));
        const [row] = await tx.unsafe(`select to_jsonb(public.${name(fn)}(${keys.map((key, n) => `${name(key)} => ($${n + 1}::text)::${types[key]}`).join(", ")})) as answer`, values);
        return row.answer;
      }
      const values = []; const where = []; let order = ""; let limit = "";
      for (const [key, value] of url.searchParams) {
        if (key === "order") order = ` order by ${value.split(",").map((part) => { const [column, way] = part.split("."); return `${name(column)} ${way === "desc" ? "desc" : "asc"}`; }).join(", ")}`;
        else if (key === "limit") limit = ` limit ${Number(value)}`;
        else if (!["select", "columns"].includes(key)) { const [, how, what] = value.match(/^(eq|neq)\.(.*)$/); values.push(what); where.push(`${name(key)}::text ${how === "eq" ? "=" : "<>"} $${values.length}`); }
      }
      const filter = where.length ? ` where ${where.join(" and ")}` : "";
      if (req.method === "GET") return await tx.unsafe(`select ${url.searchParams.get("select").split(",").map(name).join(", ")} from public.${name(fn)}${filter}${order}${limit}`, values);
      const row = JSON.parse(body); const columns = Object.keys(row);
      if (req.method === "POST") { await tx.unsafe(`insert into public.${name(fn)}(${columns.map(name).join(", ")}) select ${columns.map(name).join(", ")} from jsonb_populate_record(null::public.${name(fn)}, $1::text::jsonb)`, [body]); return null; }
      if (!filter) throw Object.assign(new Error("UPDATE requires a WHERE clause"), { code: "21000" });
      await tx.unsafe(`update public.${name(fn)} t set ${columns.map((column) => `${name(column)} = r.${name(column)}`).join(", ")} from jsonb_populate_record(null::public.${name(fn)}, $${values.length + 1}::text::jsonb) r${filter.replaceAll(' "', ' t."')}`, [...values, body]); return null;
    });
  }

  // ---------- the made-up phone company ----------
  const orders = []; const created = { secrets: [], assistants: 0, apps: 0 }; let brokenRest = "";
  function company(method, where, body) {
    if (where === "/ai/openai/models") return [200, { data: [{ id: "anthropic/claude-haiku-4-5" }, { id: "anthropic/claude-haiku-5-5" }] }];
    if (where === "/integration_secrets") { if (method === "GET") return [200, { data: created.secrets.map((identifier) => ({ identifier })) }]; created.secrets.push(body.identifier); return [201, {}]; }
    if (where === "/ai/assistants") { created.assistants += 1; return [200, { id: "assistant-test-1" }]; }
    if (where === "/call_control_applications") { created.apps += 1; return [201, { data: { id: "9001" } }]; }
    const action = where.match(/^\/calls\/([^/]+)\/actions\/([a-z_]+)$/);
    if (action) { orders.push({ call: decodeURIComponent(action[1]), name: action[2], body }); return [200, { data: { result: "ok" } }]; }
    return [200, {}];
  }
  server = http.createServer((req, res) => {
    const parts = []; req.on("data", (chunk) => parts.push(chunk)); req.on("end", async () => {
      const url = new URL(req.url, "http://127.0.0.1"); const body = Buffer.concat(parts).toString("utf8");
      const answer = (status, data) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(data === undefined ? "" : JSON.stringify(data)); };
      if (url.pathname.startsWith("/phone/")) return answer(...company(req.method, url.pathname.slice(6), body ? JSON.parse(body) : null));
      try { if (brokenRest && url.pathname.endsWith(brokenRest)) throw new Error("made-up outage"); const data = await rest(req, url, body); return answer(200, (req.headers.accept || "").includes("vnd.pgrst.object") && Array.isArray(data) ? data[0] ?? null : data); }
      catch (error) { return answer(400, { code: error.code ?? "P0001", message: error.message }); }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`; const port = server.address().port + 1 > 65000 ? 20001 : server.address().port + 1;

  // The function runs from a copy laid out like the real folder; the only thing changed is where the phone company's address leads.
  fs.cpSync("supabase/functions/_shared", path.join(scratch, "functions/_shared"), { recursive: true });
  fs.cpSync("docs/drafts/functions/receptionist-call-webhook", path.join(scratch, "functions/receptionist-call-webhook"), { recursive: true });
  fs.copyFileSync("package.json", path.join(scratch, "package.json")); fs.symlinkSync(path.resolve("node_modules"), path.join(scratch, "node_modules"));
  fs.writeFileSync(path.join(scratch, "functions/start.ts"), `const real = globalThis.fetch;\nglobalThis.fetch = (input, init) => { const url = String(input instanceof Request ? input.url : input); return url.startsWith("https://api.telnyx.com/v2/") ? real("${base}/phone/" + url.slice(26), init) : real(input, init); };\nawait import("./receptionist-call-webhook/index.ts");\n`);
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  const b64 = (bytes) => Buffer.from(bytes).toString("base64"); const publicKey = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
  const start = async (extra) => {
    deno?.kill(); let log = "";
    deno = spawn(path.resolve("node_modules/.bin/deno"), ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", "--allow-sys", "--allow-net=127.0.0.1", "functions/start.ts"], {
      cwd: scratch,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, DENO_NO_UPDATE_CHECK: "1", DENO_SERVE_ADDRESS: `tcp:127.0.0.1:${port}`, SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: "service", SUPABASE_ANON_KEY: "anon", NXQ_AUTOMATION_WORKER_TOKEN: "worker",
        NXQ_RECEPTIONIST_PROVIDER: "telnyx", NXQ_RECEPTIONIST_PROVIDER_KEY: "phone-key", NXQ_RECEPTIONIST_AI_KEY: "ai-key", NXQ_RECEPTIONIST_WEBHOOK_SECRET: publicKey, NXQ_RECEPTIONIST_PORTAL_URL: "https://portal.example.com", NXQ_RECEPTIONIST_ESTIMATED_CENTS_PER_MINUTE: "5", ...extra },
    });
    for (const stream of [deno.stdout, deno.stderr]) stream.on("data", (chunk) => { log += chunk; });
    for (let tries = 0; tries < 150; tries += 1) { try { await fetch(`http://127.0.0.1:${port}`); return; } catch { await new Promise((resolve) => setTimeout(resolve, 100)); } }
    throw new Error(`The function did not start: ${log.slice(0, 600)}`);
  };
  const post = async (raw, headers = {}) => { const answer = await fetch(`http://127.0.0.1:${port}`, { method: "POST", headers, body: raw }); return { status: answer.status, body: await answer.json(), origin: answer.headers.get("access-control-allow-origin") }; };
  const send = async (type, call, payload = {}, key = pair.privateKey) => {
    const raw = JSON.stringify({ data: { record_type: "event", event_type: type, id: randomBytes(6).toString("hex"), occurred_at: new Date().toISOString(), payload: { call_control_id: call, ...payload } } });
    const at = Math.floor(Date.now() / 1000);
    return await post(raw, { "telnyx-timestamp": String(at), "telnyx-signature-ed25519": b64(await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(`${at}|${raw}`))) });
  };
  const ring = (call, extra = {}, key) => send("call.initiated", call, { direction: "incoming", state: "parked", from: CALLER, to: NUMBER, ...extra }, key);
  const orderFor = (call, step) => orders.find((order) => order.call === call && order.name === step);
  // A whole conversation: ringing, the assistant uses its message tool, both say goodbye, the bill arrives.
  async function talk(call, message, { seconds = 71, price = "0.0712", from = CALLER } = {}) {
    const rang = await ring(call, { from }); const answered = orderFor(call, "answer"); const note = answered?.body.client_state;
    const over = { client_state: note, duration_sec: seconds, from, to: NUMBER, messages: [{ role: "assistant", content: "How can I help?" }, { role: "user", content: "Hello" }, { role: "assistant", tool_calls: [{ id: "t", type: "function", function: { name: "take_message", arguments: JSON.stringify(message) } }] }, { role: "assistant", content: "Goodbye" }] };
    const ended = await send("call.conversation.ended", call, over); const again = await send("call.conversation.ended", call, over);
    const paid = await send("call.cost", call, { status: "success", total_cost: price, cost_parts: [{ currency: "USD", cost: price }] });
    const [row] = await sql`select * from public.receptionist_calls where provider_call_id = ${call}`;
    return { rang, answered, ended, again, paid, row };
  }

  // ======== switched off ========
  await start({});
  check("switched off, a call is answered by nobody and nothing is written", (await ring("call-off")).status === 503 && orders.length === 0 && (await sql`select 1 from public.receptionist_calls where provider_call_id = 'call-off'`).length === 0);

  // ======== the owner's one button ========
  const press = (who) => post("{}", { authorization: `Bearer ${who}`, "x-terium-action": "prepare" });
  check("a client or a stranger cannot press the owner's setup button", (await press("client-login")).status === 403 && (await press("nobody")).status === 403 && created.assistants === 0);
  const pressed = await press("owner-login"); const [{ phone_setup: setup }] = await sql`select phone_setup from public.receptionist_global_settings`;
  check("the owner presses once: the phone side is created and remembered, no key in the database", pressed.status === 200 && pressed.body.ok === true && pressed.origin === "https://portal.example.com" && created.assistants === 1 && created.apps === 1 && setup.assistantId === "assistant-test-1" && !JSON.stringify(setup).includes("key"), JSON.stringify(pressed));

  await start({ NXQ_RECEPTIONIST_ENABLED: "true" });
  // ======== the owner allows it, the client sets it up ========
  check("before anybody is allowed, a call is turned away without picking up", (await ring("call-early")).status === 200 && orderFor("call-early", "reject") !== undefined && !orderFor("call-early", "answer"));
  await owner("select public.owner_set_receptionist_global(true, 20, 20)");
  await sql`update public.nxq_platform_cost_settings set enabled = true, emergency_stop = false, monthly_limit_cents = 2000 where singleton`; // the owner's monthly cost stop, as on staging
  await owner("select public.owner_set_receptionist_number($1, $2)", clientId, NUMBER);
  await owner("select public.owner_set_receptionist_client($1, true, 50, 300)", clientId);
  const [{ saved }] = await client(`select public.client_save_my_receptionist_setup($1::text::jsonb) as saved`, JSON.stringify({ purposes: ["bookings", "questions"], time_zone: "America/Los_Angeles", open_hours: [0, 1, 2, 3, 4, 5, 6].map((d) => ({ d, from: "00:00", to: "24:00" })), avoid_topics: ["Staff names"], done: true }));
  await client("select public.client_update_my_receptionist(true, 'Bright Pipe', $1, null)", SHOP_PHONE);
  check("the client finishes the setup steps and switches it on", saved.ok === true, JSON.stringify(saved));

  // ======== from ringing to the calendar ========
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10); const wish = `${day}T14:00:00`; // without a zone, the way people say it: the business's own two o'clock
  const one = await talk("call-one", { name: "Maya Torres", reason: "Kitchen sink leaks", urgency: "normal", requested_start: wish });
  const assistant = one.answered?.body.assistant;
  check("it picks up and says first that it is an AI, for the right business", one.rang.status === 200 && assistant?.id === "assistant-test-1" && /AI assistant answering for Bright Pipe/.test(assistant.greeting), JSON.stringify([one.rang.body, one.row?.blocked_reason, one.answered?.body]));
  check("the assistant got this business's own rules: hours, forbidden subjects, the person to pass on to", /Staff names/.test(assistant?.instructions) && /open/i.test(assistant?.instructions) && JSON.stringify(assistant?.tools).includes(SHOP_PHONE));
  check("the phone line hears nothing about why, and our answer to the phone company holds no facts", JSON.stringify(one.rang.body) === '{"ok":true}');
  check("the call is finished, with its minutes counted once", one.ended.status === 200 && one.row?.status === "finished" && one.row.billed_minutes === 2 && (await sql`select sum(minutes_billed)::int as minutes from public.receptionist_minutes_ledger where client_id = ${clientId}`)[0].minutes === 2, JSON.stringify([one.ended, one.row?.status, one.row?.billed_minutes]));
  const calendar = () => client("select title, starts_at, source from public.client_calendar_events where source = 'call' order by created_at");
  const events = await calendar();
  check("the wish stands on the client's own calendar, at two o'clock their time, once", events.length === 1 && events[0].title.startsWith("Asked by phone") && new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short", timeStyle: "short", hour12: false }).format(events[0].starts_at) === `${day}, 14:00`, JSON.stringify(events));
  const [{ list }] = await client("select to_jsonb(public.client_my_receptionist_calls()) as list");
  check("the client sees the call, the name and the reason in their list", JSON.stringify(list).includes("Maya Torres") && JSON.stringify(list).includes("Kitchen sink leaks"));
  const [cost] = await sql`select status, estimated_cost_cents, actual_cost_cents from public.nxq_platform_cost_reservations where idempotency_key = 'receptionist-telnyx-call-one'`;
  check("the money held for the call is settled with the real price", one.paid.status === 200 && cost?.actual_cost_cents === 8 && cost.actual_cost_cents <= cost.estimated_cost_cents, JSON.stringify(cost));

  // ======== a time that is already taken, also in the client's other calendar ========
  const two = await talk("call-two", { name: "Ben Ortiz", reason: "Same afternoon please", requested_start: `${wish.slice(0, 11)}14:30:00` });
  check("a second wish at the same time is kept, and says that the time is taken", two.row?.outcome === "booking_requested" && (await calendar()).at(-1).title === "Asked by phone, time is taken: Ben Ortiz", JSON.stringify(await calendar()));
  await sql`select public.calendar_connect(${clientId}, ${CLIENT}, 'google', 'link', 'https://calendar.google.com/calendar/ical/x/private-abc/basic.ics', 'calendar-connect-1')`;
  const file = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Test//EN", "BEGIN:VEVENT", "UID:dentist", `DTSTAMP:${day.replaceAll("-", "")}T000000Z`, `DTSTART:${day.replaceAll("-", "")}T180000Z`, `DTEND:${day.replaceAll("-", "")}T190000Z`, "SUMMARY:Dentist", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const busy = busyFromFile(ICAL, file, { from: Date.now(), to: Date.now() + 30 * 86_400_000 }, "America/Los_Angeles");
  await sql.unsafe("select public.calendar_store_busy($1, 'google', $2::text::jsonb)", [clientId, JSON.stringify(busy)]);
  const three = await talk("call-three", { name: "Cleo Park", reason: "Morning visit", requested_start: `${day}T10:30:00-08:00` });
  check("a time that is busy in the connected calendar counts as taken too", (await calendar()).length === 3 && (await calendar()).at(-1).title === "Asked by phone, time is taken: Cleo Park", JSON.stringify(await calendar()));
  check("the assistant was told nothing about that calendar", !/dentist|busy|calendar\.google/i.test(JSON.stringify(three.answered?.body ?? "busy")));

  // ======== an ordinary message, and a caller nobody should lose ========
  const four = await talk("call-four", { name: "Dee", reason: "Asks for a call back" });
  check("an ordinary message becomes a new lead, not an appointment", four.row?.outcome === "lead_created" && (await calendar()).length === 3, four.row?.outcome);

  // ======== who does not get through ========
  const strange = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  check("an event the phone company did not sign is refused and leaves no trace", (await ring("call-fake", {}, strange.privateKey)).status === 401 && !orders.some((order) => order.call === "call-fake") && (await sql`select 1 from public.receptionist_calls where provider_call_id = 'call-fake'`).length === 0);
  await ring("call-spam", { caller_id_name: "SPAM LIKELY", from: "+15557779999" });
  check("a marked spam call is turned away without picking up", orderFor("call-spam", "reject") !== undefined && !orderFor("call-spam", "answer"));
  await ring("call-other", { to: "+15560009999" });
  check("a number that belongs to nobody is turned away", orderFor("call-other", "reject") !== undefined);
  brokenRest = "nxq_reserve_platform_usage"; await ring("call-cap", { from: "+15557770555" }); brokenRest = "";
  check("when the cost stop says no, no call is answered", orderFor("call-cap", "reject") !== undefined && !orderFor("call-cap", "answer"));
  await sql`update public.receptionist_settings set monthly_minute_cap = 2 where client_id = ${clientId}`;
  await ring("call-full", { from: "+15557770556" });
  check("with the minutes used up, the caller is put through to the business instead", orderFor("call-full", "answer") !== undefined && !orderFor("call-full", "answer")?.body.assistant && Buffer.from(orderFor("call-full", "answer").body.client_state, "base64").toString().includes(SHOP_PHONE));
  await client("select public.client_update_my_receptionist(false, null, null, null)"); await ring("call-client-off", { from: "+15557770557" });
  check("the client's own switch stops the assistant at once", !orderFor("call-client-off", "answer")?.body.assistant);
  const attention = await sql`select details::text as details, summary from public.automation_escalations where escalation_type like 'receptionist_%'`;
  check("no caller's number or words are in any alert to the owner", attention.every((row) => !/\+1555|Maya|sink/.test(row.details + row.summary)));
} catch (error) { check("the test ran to the end", false, error.stack); } finally {
  deno?.kill(); server?.closeAllConnections(); server?.close(); await sql?.end({ timeout: 2 }); fs.rmSync(scratch, { recursive: true, force: true });
  psql(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${database}' and pid <> pg_backend_pid();`);
  psql(`drop database if exists "${database}" with (force);\ndrop role if exists ${login};${roles.split(",").filter(Boolean).map((role) => `\ndrop role if exists ${role};`).join("")}`);
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nEvery pretend call went the whole way. No real phone company, AI or calendar was contacted.");
process.exit(failures ? 1 : 0);
