// The parts of the nightly backup that need no database: locking, the storage signature, packing, and which tables are left out.
// Used by supabase/functions/run-nightly-backup, scripts/backup/*.mjs and the tests, so it only uses what both Deno and Node have.
//
// Every object is locked on its own with a fresh AES-256-GCM key, and that key is locked with the owner's PUBLIC key (RSA-OAEP).
// The server never holds the private key, so whoever gets into the server or the storage account still cannot read an old backup.
// The object's own name is part of the lock: an object moved to another name no longer opens.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAGIC = encoder.encode("NXQB1\n");
export const PART_BYTES = 4 * 1024 * 1024;

// Everything in the "public" schema is saved, new tables too. Only logs that nothing links to and that fill up by themselves are left out.
export const SKIPPED_TABLES = Object.freeze({
  automation_audit_log: "a 30-day log of what the workers did",
  nxq_provider_health_events: "a log of health checks that starts again by itself",
});
export const SIGN_IN_TABLES = Object.freeze(["users", "identities", "mfa_factors"]);

export const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha256 = (data) => crypto.subtle.digest("SHA-256", typeof data === "string" ? encoder.encode(data) : data);
const quote = (name) => `"${String(name).replaceAll('"', '""')}"`;
export const tableSql = (schema, table) => `${quote(schema)}.${quote(table)}`;
export const columnsSql = (columns) => columns.map(quote).join(", ");

export function joinBytes(chunks) {
  const all = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  return all;
}

// ---- keys and locking ----
const RSA = { name: "RSA-OAEP", hash: "SHA-256" };
function pemBytes(pem, label) {
  const body = new RegExp(`-----BEGIN ${label}-----([\\s\\S]+?)-----END ${label}-----`).exec(String(pem).replaceAll("\\n", "\n"))?.[1];
  if (!body) throw new Error(`This is not a ${label.toLowerCase()} in PEM form.`);
  return Uint8Array.from(atob(body.replace(/\s+/g, "")), (char) => char.charCodeAt(0));
}
export async function readPublicKey(pem) {
  const key = await crypto.subtle.importKey("spki", pemBytes(pem, "PUBLIC KEY"), RSA, false, ["encrypt"]);
  if (key.algorithm.modulusLength < 3072) throw new Error("The backup key is too short.");
  return key;
}
export const readPrivateKey = (pem) => crypto.subtle.importKey("pkcs8", pemBytes(pem, "PRIVATE KEY"), RSA, false, ["decrypt"]);

export async function lock(publicKey, name, plain) {
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, publicKey, secret));
  const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(name) }, key, plain));
  return joinBytes([MAGIC, new Uint8Array([wrapped.length >> 8, wrapped.length & 255]), wrapped, iv, body]);
}

export async function unlock(privateKey, name, sealed) {
  if (sealed.length < MAGIC.length + 2 || !MAGIC.every((byte, index) => sealed[index] === byte)) throw new Error(`${name} is not a backup file.`);
  let at = MAGIC.length;
  const size = (sealed[at] << 8) | sealed[at + 1]; at += 2;
  const wrapped = sealed.subarray(at, at + size); at += size;
  const iv = sealed.subarray(at, at + 12); at += 12;
  try {
    const secret = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, privateKey, wrapped);
    const key = await crypto.subtle.importKey("raw", secret, "AES-GCM", false, ["decrypt"]);
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(name) }, key, sealed.subarray(at)));
  } catch { throw new Error(`${name} does not open: wrong key, or the file was changed.`); }
}

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export const squeeze = (bytes) => through(bytes, new CompressionStream("gzip"));
export const unsqueeze = (bytes) => through(bytes, new DecompressionStream("gzip"));
export const lockJson = async (publicKey, name, value) => lock(publicKey, name, await squeeze(encoder.encode(JSON.stringify(value))));
export const unlockJson = async (privateKey, name, sealed) => JSON.parse(decoder.decode(await unsqueeze(await unlock(privateKey, name, sealed))));

// ---- packing the tables into parts ----
// Small tables share a part, a big table runs over several. `pieces` says where a table's bytes are: [part number, start, length].
export function partPacker(save, partBytes = PART_BYTES) {
  let chunks = []; let filled = 0; let part = 1;
  const flush = async () => {
    if (!filled) return;
    const bytes = joinBytes(chunks); chunks = []; filled = 0;
    await save(part, bytes); part += 1;
  };
  return {
    async add(pieces, bytes) {
      let rest = bytes;
      while (rest.length) {
        const take = rest.subarray(0, partBytes - filled);
        const last = pieces.at(-1);
        if (last && last[0] === part && last[1] + last[2] === filled) last[2] += take.length; else pieces.push([part, filled, take.length]);
        chunks.push(new Uint8Array(take)); filled += take.length; rest = rest.subarray(take.length);
        if (filled === partBytes) await flush();
      }
    },
    async finish() { await flush(); return part - 1; },
  };
}
export const partName = (folder, number) => `${folder}/part-${String(number).padStart(5, "0")}`;
// COPY writes one line per row and escapes line breaks inside a value, so lines are rows.
export function countRows(bytes) { let rows = 0; for (const byte of bytes) if (byte === 10) rows += 1; return rows; }

// ---- names ----
export const backupFolder = (date) => `database/${date}`;
export const manifestName = (date) => `${backupFolder(date)}/manifest`;
// One full copy of every file per calendar month. The name is a fingerprint, so the storage account never shows a client's file name.
export async function fileName(date, file) {
  return `files/${date.slice(0, 7)}/${hex(await sha256(JSON.stringify([file.bucket, file.name, file.version, file.size])))}`;
}

// ---- storage (any S3-compatible one, for example Cloudflare R2) ----
const uriPart = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
async function hmac(key, text) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(text)));
}
// AWS Signature Version 4. `now` can be given so that a test can compare with Amazon's published example.
export async function signRequest({ method, url, headers = {}, body = new Uint8Array(), keyId, secret, region = "auto", now = new Date() }) {
  const target = new URL(url);
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = stamp.slice(0, 8);
  const bodyHash = hex(await sha256(body));
  const all = { ...headers, host: target.host, "x-amz-content-sha256": bodyHash, "x-amz-date": stamp };
  const names = Object.keys(all).map((name) => name.toLowerCase()).sort();
  const values = Object.fromEntries(Object.entries(all).map(([name, value]) => [name.toLowerCase(), String(value).trim()]));
  const query = [...target.searchParams].map(([key, value]) => `${uriPart(key)}=${uriPart(value)}`).sort().join("&");
  const request = [method, target.pathname, query, ...names.map((name) => `${name}:${values[name]}`), "", names.join(";"), bodyHash].join("\n");
  const scope = `${day}/${region}/s3/aws4_request`;
  let key = encoder.encode(`AWS4${secret}`);
  for (const step of [day, region, "s3", "aws4_request"]) key = await hmac(key, step);
  const signature = hex(await hmac(key, ["AWS4-HMAC-SHA256", stamp, scope, hex(await sha256(request))].join("\n")));
  const { host: _host, ...sent } = all; // the browser and Deno set it themselves
  return { ...sent, Authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}` };
}

export function backupStore({ endpoint, bucket, keyId, secret, region = "auto", send = fetch }) {
  const base = new URL(endpoint);
  if (base.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("The backup storage address must start with https.");
  const call = async (method, url, body) => {
    for (let attempt = 1; ; attempt += 1) {
      let failure;
      try {
        const headers = await signRequest({ method, url, body, keyId, secret, region });
        const response = await send(url, { method, headers, body, signal: AbortSignal.timeout(60_000) });
        if (response.ok) return response;
        await response.body?.cancel();
        failure = `answered ${response.status}`;
        if (response.status < 500 && response.status !== 429) attempt = 3;
      } catch (error) { failure = error instanceof Error ? error.name : "failed"; }
      if (attempt >= 3) throw new Error(`Backup storage ${failure} (${method}).`);
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
    }
  };
  const place = (name) => `${base.origin}/${uriPart(bucket)}/${name.split("/").map(uriPart).join("/")}`;
  return {
    put: async (name, bytes) => { await (await call("PUT", place(name), bytes)).body?.cancel(); },
    get: async (name) => new Uint8Array(await (await call("GET", place(name))).arrayBuffer()),
    async list(prefix) {
      const names = new Set(); let token = "";
      do {
        const url = new URL(`${base.origin}/${uriPart(bucket)}`);
        url.searchParams.set("list-type", "2"); url.searchParams.set("prefix", prefix);
        if (token) url.searchParams.set("continuation-token", token);
        const xml = await (await call("GET", url.toString())).text();
        for (const match of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) names.add(match[1]); // our names never hold a character XML would escape
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] || "") : "";
        token = token.replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
      } while (token);
      return names;
    },
  };
}
