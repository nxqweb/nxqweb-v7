// Offline checks for Supabase's new kind of database keys (supabase/functions/_shared/database-keys.ts, docs/DATABASE_KEYS.md). Pretend keys, no network outside this computer.
// It does not prove how Supabase itself answers; that needs the real keys, once.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed += 1; };
let env = {};
globalThis.Deno = { env: { get: (name) => env[name] } };
const { keyHeaders, pickNamedKey, publicKey, serverKey, serverKeyIfSet } = await import("../supabase/functions/_shared/database-keys.ts");
const secret = (name) => `sb_${"secret"}_${name}`; // put together here, so no line looks like a real key
const open = (name) => `sb_publishable_${name}`;
const refuses = (run) => { try { run(); return ""; } catch (error) { return error.message; } };

env = { SUPABASE_SERVICE_ROLE_KEY: " old-server ", SUPABASE_ANON_KEY: "old-public" };
check("without new keys everything stays on the old pair", serverKey() === "old-server" && serverKeyIfSet() === "old-server" && publicKey() === "old-public");
env = { ...env, SUPABASE_SECRET_KEYS: JSON.stringify({ other: secret("b"), default: secret("a") }), SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: open("a") }) };
check("as soon as the new keys are there, they are used", serverKey() === secret("a") && serverKeyIfSet() === secret("a") && publicKey() === open("a"));
env = { SUPABASE_SECRET_KEYS: env.SUPABASE_SECRET_KEYS, SUPABASE_PUBLISHABLE_KEYS: env.SUPABASE_PUBLISHABLE_KEYS };
check("it works with the old pair gone", serverKey() === secret("a") && publicKey() === open("a"));
check("one key under another name is used, two without a \"default\" are not guessed between", pickNamedKey(JSON.stringify({ web: open("x") }), "sb_publishable_") === open("x") && pickNamedKey(JSON.stringify({ a: open("x"), b: open("y") }), "sb_publishable_") === "");
check("a list that is empty, broken or of another shape counts as no list", ["", "{", "[]", "null", "7", "{}", '{"default":""}', '{"default":5}', JSON.stringify([open("x")])].every((list) => pickNamedKey(list, "sb_publishable_") === ""));
env = { SUPABASE_SECRET_KEYS: JSON.stringify({ default: open("wrong") }), SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({ default: secret("wrong") }), SUPABASE_SERVICE_ROLE_KEY: "old-server", SUPABASE_ANON_KEY: "old-public" };
check("a public key is never taken for the server key, nor the other way round", serverKey() === "old-server" && publicKey() === "old-public");
env = {};
check("with no key at all the function stops, and names the settings, never a value", serverKeyIfSet() === "" && /SUPABASE_SECRET_KEYS/.test(refuses(serverKey)) && /SUPABASE_PUBLISHABLE_KEYS/.test(refuses(publicKey)));
check("a new key is never sent as a login token, an old one still is", JSON.stringify(keyHeaders(open("a"))) === JSON.stringify({ apikey: open("a") }) && keyHeaders("old").Authorization === "Bearer old" && keyHeaders("old").apikey === "old");

// The real Supabase library against a small pretend server: which key does it send where?
const heard = [];
const server = http.createServer((request, response) => { heard.push(request.headers); request.resume(); response.setHeader("content-type", "application/json"); response.end("[]"); });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = `http://127.0.0.1:${server.address().port}`;
const off = { auth: { persistSession: false, autoRefreshToken: false } };
await createClient(address, secret("a"), off).from("clients").select("id");
await createClient(address, open("a"), { ...off, global: { headers: { Authorization: "Bearer the-persons-login" } } }).from("clients").select("id");
server.close();
check("the Supabase library sends the new server key as the key, and no other key next to it", heard[0]?.apikey === secret("a") && [undefined, `Bearer ${secret("a")}`].includes(heard[0].authorization));
check("a signed-in person's own login goes along with the new public key", heard[1]?.apikey === open("a") && heard[1].authorization === "Bearer the-persons-login");

// "JWT issued at future": the database's clock is a moment behind the new pass. The call is sent again, and nothing else ever is.
const { patientFetch, passTooNew } = await import("../supabase/functions/_shared/patient-fetch.mjs");
const says = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const tooNew = () => says(401, { code: "PGRST303", details: null, hint: null, message: "JWT issued at future" });
const play = async (answers, input = "https://mock.supabase.co/rest/v1/rpc/x", init = { method: "POST", body: "{\"a\":1}" }) => {
  const sent = []; const waits = [];
  const send = async (what, how) => { sent.push(what instanceof Request ? await what.text() : how.body); return answers[Math.min(sent.length, answers.length) - 1](); };
  const answer = await patientFetch(send, async (ms) => { waits.push(ms); })(input, init);
  return { status: answer.status, text: await answer.text(), sent, waits };
};
const second = await play([tooNew, () => says(200, "[1]")]);
check("a call turned away because the pass is too new is sent again, with the same words in it", second.status === 200 && second.text === "[1]" && second.sent.length === 2 && second.sent[0] === second.sent[1] && second.waits.length === 1);
const never = await play([tooNew]);
check("it gives up after three tries and hands on the real answer", never.status === 401 && /issued at future/.test(never.text) && never.sent.length === 3);
for (const [what, answer] of [["an expired login", () => says(401, { code: "PGRST303", message: "JWT expired" })], ["a wrong key", () => says(401, { message: "Invalid API key" })], ["no permission", () => says(403, { code: "42501", message: "permission denied" })],
  ["a database error", () => says(500, { code: "57014", message: "canceling statement due to statement timeout" })], ["a saved row", () => says(201, "[]")], ["an answer that is no JSON", () => says(401, "<html>")]]) {
  const once = await play([answer]);
  check(`${what} is passed on at once, never sent twice`, once.sent.length === 1 && once.waits.length === 0 && once.text === await answer().text());
}
const asRequest = await play([tooNew, tooNew, () => says(200, "ok")], new Request("https://mock.supabase.co/rest/v1/clients", { method: "POST", body: "row" }), undefined);
check("a ready-made request is copied for each try", asRequest.status === 200 && asRequest.sent.join() === "row,row,row");
check("reading the answer leaves it readable", await (async () => { const answer = tooNew(); return await passTooNew(answer) && /PGRST303/.test(await answer.text()); })());
let knocks = 0;
const clock = http.createServer((request, response) => { knocks += 1; request.resume(); response.setHeader("content-type", "application/json"); if (knocks === 1) { response.statusCode = 401; response.end('{"code":"PGRST303","details":null,"hint":null,"message":"JWT issued at future"}'); } else response.end('[{"id":1}]'); });
await new Promise((resolve) => clock.listen(0, "127.0.0.1", resolve));
const late = await createClient(`http://127.0.0.1:${clock.address().port}`, secret("a"), { ...off, global: { fetch: patientFetch(undefined, async () => {}) } }).from("clients").select("id");
clock.close();
check("the Supabase library gets its rows on the second try", knocks === 2 && !late.error && late.data.length === 1);

// Nobody reads the keys on their own.
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && /\.(ts|mjs|patch)$/.test(entry.name)).map((entry) => path.join(entry.parentPath, entry.name));
const code = ["supabase/functions", "docs/drafts/functions", "netlify"].flatMap(files).filter((file) => !file.endsWith("_shared/database-keys.ts"));
const strays = code.filter((file) => /["'](SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|SUPABASE_SECRET_KEYS|SUPABASE_PUBLISHABLE_KEYS)["']/.test(fs.readFileSync(file, "utf8")));
check(`every function asks _shared/database-keys.ts for its key ${strays.join(", ")}`, code.length > 60 && strays.length === 0);
const alone = code.filter((file) => /\.(ts|mjs)$/.test(file) && !file.endsWith("_shared/database-client.ts") && /from ["'](npm:)?@supabase\/supabase-js/.test(fs.readFileSync(file, "utf8")));
check(`every function opens the database through _shared/database-client.ts ${alone.join(", ")}`, alone.length === 0);
check("the website opens the database the same patient way", /createClient\(supabaseUrl!, supabaseAnonKey!, \{ global: \{ fetch: patientFetch\(\) \} \}\)/.test(fs.readFileSync("src/lib/supabaseClient.ts", "utf8")));
const asToken = code.filter((file) => /Bearer \$\{(serviceKey|serverKey|publicKey|anonKey|serviceRole(Key)?)\b/.test(fs.readFileSync(file, "utf8")));
check(`no function sends a database key as a login token ${asToken.join(", ")}`, asToken.length === 0);
const timers = fs.readdirSync("supabase/migrations").filter((file) => file.endsWith(".sql")).filter((file) => /'(apikey|Authorization)'\s*,/i.test(fs.readFileSync(`supabase/migrations/${file}`, "utf8")));
check(`the database's own timers use the worker token, not a database key ${timers.join(", ")}`, timers.length === 0);

// ---- saving: the tables of a launch only take writes from the server itself (migration 184). A client that carries the caller's login may read there, never save. scripts/manual/harness/check-calls.mjs asks a real database the same for every call.
const savesAsCaller = fs.readdirSync("supabase/functions").filter((name) => fs.existsSync(`supabase/functions/${name}/index.ts`)).flatMap((name) => {
  const code = fs.readFileSync(`supabase/functions/${name}/index.ts`, "utf8");
  return [...code.matchAll(/const (\w+) = createClient\(([\s\S]*?)\);/g)].filter(([, , options]) => /Authorization/.test(options)).filter(([, who]) => new RegExp(`\\b${who}\\s*\\.from\\([^)]*\\)\\s*\\.(insert|update|upsert|delete)\\(`).test(code)).map(() => name);
});
check(`no server function saves with the caller's own login ${savesAsCaller.join(", ")}`, savesAsCaller.length === 0);

if (failed) { console.error(`${failed} check(s) failed.`); process.exit(1); }
console.log("Database keys: all checks passed.");
