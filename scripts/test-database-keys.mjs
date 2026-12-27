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

// Nobody reads the keys on their own.
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile() && /\.(ts|mjs|patch)$/.test(entry.name)).map((entry) => path.join(entry.parentPath, entry.name));
const code = ["supabase/functions", "docs/drafts/functions", "netlify"].flatMap(files).filter((file) => !file.endsWith("_shared/database-keys.ts"));
const strays = code.filter((file) => /["'](SUPABASE_SERVICE_ROLE_KEY|SUPABASE_ANON_KEY|SUPABASE_SECRET_KEYS|SUPABASE_PUBLISHABLE_KEYS)["']/.test(fs.readFileSync(file, "utf8")));
check(`every function asks _shared/database-keys.ts for its key ${strays.join(", ")}`, code.length > 60 && strays.length === 0);
const asToken = code.filter((file) => /Bearer \$\{(serviceKey|serverKey|publicKey|anonKey|serviceRole(Key)?)\b/.test(fs.readFileSync(file, "utf8")));
check(`no function sends a database key as a login token ${asToken.join(", ")}`, asToken.length === 0);
const timers = fs.readdirSync("supabase/migrations").filter((file) => file.endsWith(".sql")).filter((file) => /'(apikey|Authorization)'\s*,/i.test(fs.readFileSync(`supabase/migrations/${file}`, "utf8")));
check(`the database's own timers use the worker token, not a database key ${timers.join(", ")}`, timers.length === 0);

if (failed) { console.error(`${failed} check(s) failed.`); process.exit(1); }
console.log("Database keys: all checks passed.");
