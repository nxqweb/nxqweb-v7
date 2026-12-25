// The locks, the storage signature, the packing and the closed door of the nightly backup. No database and no network.
// The whole way round (save, open, bring back, compare every row) is scripts/test-backup-restore-local.mjs, which needs a local PostgreSQL.
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import {
  backupStore, countRows, fileName, joinBytes, lock, lockJson, partPacker, readPrivateKey, readPublicKey, signRequest, SKIPPED_TABLES, squeeze, unlock, unlockJson, unsqueeze,
} from "../supabase/functions/_shared/backup-core.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const refuses = async (work, words) => { try { await work(); return false; } catch (error) { return error.message.includes(words); } };
const text = (value) => new TextEncoder().encode(value);
const pair = (bits) => generateKeyPairSync("rsa", { modulusLength: bits, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });

// 1. Locking
const owner = pair(3072); const stranger = pair(3072);
const publicKey = await readPublicKey(owner.publicKey); const privateKey = await readPrivateKey(owner.privateKey);
const secret = text("name\tphone\nCandles\t555-0100\n");
const sealed = await lock(publicKey, "database/a", secret);
check("the owner's key opens what the server locked", Buffer.compare(await unlock(privateKey, "database/a", sealed), secret) === 0);
check("nothing readable is left in the locked file", !Buffer.from(sealed).includes("Candles"));
check("locking the same thing twice looks different", Buffer.compare(sealed, await lock(publicKey, "database/a", secret)) !== 0);
check("another key does not open it", await refuses(async () => unlock(await readPrivateKey(stranger.privateKey), "database/a", sealed), "does not open"));
check("a file moved to another name does not open", await refuses(() => unlock(privateKey, "database/b", sealed), "does not open"));
check("one changed byte is noticed", await refuses(() => { const bad = sealed.slice(); bad[bad.length - 20] ^= 1; return unlock(privateKey, "database/a", bad); }, "does not open"));
check("something that is not a backup is refused", await refuses(() => unlock(privateKey, "x", text("hello, not a backup")), "not a backup file"));
check("a short key is refused", await refuses(() => readPublicKey(pair(2048).publicKey), "too short"));
check("a private key in the public setting is refused", await refuses(() => readPublicKey(owner.privateKey), "public key"));
check("a key pasted on one line with \\n still works", Boolean(await readPublicKey(owner.publicKey.replaceAll("\n", "\\n"))));
check("a list comes back the same", (await unlockJson(privateKey, "m", await lockJson(publicKey, "m", { a: ["\u82b1\u5e97", null, 1] }))).a[0] === "\u82b1\u5e97");
check("squeezing is lossless", Buffer.compare(await unsqueeze(await squeeze(secret)), secret) === 0);

// 2. Packing: every table comes back byte for byte whatever the sizes
const parts = new Map(); const packer = partPacker(async (number, bytes) => { parts.set(number, bytes); }, 10);
const sources = ["", "abc\n", "0123456789", "a long table that runs over several parts\n", "x", "exactly ten".slice(0, 10)].map(text);
const pieces = [];
for (const source of sources) { const mine = []; pieces.push(mine); for (let at = 0; at < source.length; at += 7) await packer.add(mine, source.subarray(at, at + 7)); }
const total = await packer.finish();
check("tables packed into parts come back whole", total === parts.size && sources.every((source, index) => Buffer.compare(joinBytes(pieces[index].map(([number, start, length]) => parts.get(number).subarray(start, start + length))), source) === 0));
check("no part is bigger than asked", [...parts.values()].every((bytes) => bytes.length <= 10));
const reused = Buffer.from("AAAA"); const kept = []; const second = partPacker(async (_number, bytes) => { kept.push(bytes); }, 100); await second.add([], reused); reused.fill("B"); await second.finish();
check("a buffer the database client uses again does not change the backup", Buffer.from(kept[0]).toString() === "AAAA");
check("rows are counted by line", countRows(text("a\nb\n")) === 2);

// 3. Storage: Amazon's published example for a signed GET (Signature Version 4, header example 1), then list pages, retry and refusal
const example = await signRequest({ method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", headers: { Range: "bytes=0-9" }, keyId: ["AKIA", "IOSFODNN7EXAMPLE"].join(""), secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1", now: new Date("2013-05-24T00:00:00Z") });
check("the signature is the one Amazon publishes", example.Authorization.endsWith("Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41"), example.Authorization);
const place = { endpoint: "https://storage.example.test", bucket: "b", keyId: "id", secret: "s" };
const pages = ["<IsTruncated>true</IsTruncated><Key>files/1</Key><NextContinuationToken>a&amp;b=</NextContinuationToken>", "<IsTruncated>false</IsTruncated><Key>files/2</Key>"]; const asked = [];
const names = await backupStore({ ...place, send: async (url) => { asked.push(new URL(url).searchParams.get("continuation-token")); return new Response(pages.shift()); } }).list("files/");
check("a long list is read to the end", [...names].join() === "files/1,files/2" && asked[1] === "a&b=");
let tries = 0; await backupStore({ ...place, send: async () => new Response("", { status: (tries += 1) < 3 ? 503 : 200 }) }).put("x", secret);
check("a storage hiccup is tried again", tries === 3);
tries = 0; const refused = await refuses(() => backupStore({ ...place, send: async () => { tries += 1; return new Response("", { status: 403 }); } }).put("x", secret), "answered 403");
check("a refused key is not hammered", refused && tries === 1);
check("a storage address without https is refused", await refuses(async () => backupStore({ ...place, endpoint: "http://storage.example.test" }), "https"));
const file = { bucket: "client-files", name: "c1/Tax papers.pdf", version: "1", size: 5 };
const [one, again, newer, nextMonth] = [await fileName("2026-12-25", file), await fileName("2026-12-31", file), await fileName("2026-12-31", { ...file, version: "2" }), await fileName("2027-01-01", file)];
check("a file is stored once a month, again when it changes, and its name stays private", one === again && one !== newer && one !== nextMonth && !one.includes("Tax") && !one.includes("c1"));

// 4. The function itself (the local test above runs it for real)
const source = fs.readFileSync("supabase/functions/run-nightly-backup/index.ts", "utf8");
check("the token is checked before anything else happens", source.indexOf("Unauthorized.") < source.indexOf("not set up yet") && source.indexOf("not set up yet") < source.indexOf("createClient(setting"));
check("it only reads from the database", !/\b(insert into|update |delete from|truncate|drop )/i.test(source.replace(/\/\/.*$/gm, "")) && source.includes("read only"));
check("an error message never carries database text", source.includes("Stopped while") && !/error: error\.message/.test(source));
const linked = fs.readdirSync("supabase/migrations").filter((name) => name.endsWith(".sql")).some((name) => new RegExp(`references\\s+public\\.(${Object.keys(SKIPPED_TABLES).join("|")})\\b`, "i").test(fs.readFileSync(`supabase/migrations/${name}`, "utf8")));
check("nothing links to a table that is left out", !linked);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll nightly backup checks passed.");
process.exit(failures ? 1 : 0);
