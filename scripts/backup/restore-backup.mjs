// Opens a nightly backup (supabase/functions/run-nightly-backup) and, if asked, puts it into a NEW, EMPTY project. It refuses a database that already has accounts in it.
//   node scripts/backup/restore-backup.mjs --date 2027-01-31 --key <backup-private-key.pem>              opens everything, counts it, changes nothing
//   ... --database            also loads the tables into NXQ_RESTORE_DB_URL (build that database from supabase/migrations first)
//   ... --files               also uploads the files to NXQ_RESTORE_SUPABASE_URL with NXQ_RESTORE_SERVICE_ROLE_KEY
// The storage account comes from NXQ_BACKUP_S3_ENDPOINT, _BUCKET, _KEY_ID and _SECRET. All settings are environment variables, so no secret ends up in the command history.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import postgres from "postgres";
import { backupStore, columnsSql, countRows, fileName, joinBytes, manifestName, partName, readPrivateKey, tableSql, unlock, unlockJson, unsqueeze } from "../../supabase/functions/_shared/backup-core.mjs";

export async function openBackup({ store, privateKey, date }) {
  const manifest = await unlockJson(privateKey, manifestName(date), await store.get(manifestName(date)));
  if (manifest.format !== 1 || manifest.date !== date) throw new Error("This backup was made by another version of the tool.");
  let open = { number: 0, bytes: null };
  const part = async (number) => {
    if (open.number !== number) { const name = partName(manifest.folder, number); open = { number, bytes: await unsqueeze(await unlock(privateKey, name, await store.get(name))) }; }
    return open.bytes;
  };
  // The bytes of one table, piece by piece, so a big table never sits in memory as a whole.
  async function* tableBytes(table) {
    let rows = 0;
    for (const [number, start, length] of table.pieces) {
      const bytes = (await part(number)).subarray(start, start + length);
      if (bytes.length !== length) throw new Error(`${table.schema}.${table.table}: a piece is too short.`);
      rows += countRows(bytes); yield bytes;
    }
    if (rows !== table.rows) throw new Error(`${table.schema}.${table.table}: ${rows} rows instead of ${table.rows}.`);
  }
  const file = async (item) => { const name = await fileName(date, item); return unlock(privateKey, name, await store.get(name)); };
  return { manifest, tableBytes, file };
}

export async function checkBackup(backup, store) {
  let rows = 0;
  for (const table of backup.manifest.tables) for await (const bytes of backup.tableBytes(table)) rows += countRows(bytes);
  const have = await store.list(`files/${backup.manifest.date.slice(0, 7)}/`);
  const missing = []; let opened = 0;
  for (const item of backup.manifest.files) {
    if (!have.has(await fileName(backup.manifest.date, item))) { missing.push(item); continue; }
    const bytes = await backup.file(item);
    if (item.size && bytes.length !== item.size) throw new Error("A file has the wrong size.");
    opened += 1;
  }
  return { tables: backup.manifest.tables.length, rows, files: opened, missing };
}

export async function restoreDatabase(backup, sql) {
  const { manifest } = backup;
  const [{ accounts }] = await sql`select count(*)::int as accounts from auth.users`;
  if (accounts) throw new Error("This database already has accounts in it. A backup only goes into a new, empty project. Nothing was changed.");
  const present = new Map((await sql`
    select n.nspname || '.' || c.relname as name, array_agg(a.attname::text) as columns from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
    where c.relkind = 'r' and n.nspname in ('public', 'auth') and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' group by 1`).map((row) => [row.name, row.columns]));
  const gaps = manifest.tables.flatMap((table) => {
    const columns = present.get(`${table.schema}.${table.table}`);
    return columns ? table.columns.filter((name) => !columns.includes(name)).map((name) => `${table.schema}.${table.table}.${name}`) : [`${table.schema}.${table.table}`];
  });
  if (gaps.length) throw new Error(`This database is not built from the same updates (the backup is at ${manifest.migration || "an unknown update"}). Missing: ${gaps.slice(0, 10).join(", ")}. Nothing was changed.`);

  await sql.begin(async (tx) => {
    // Triggers and link checks stay off while loading: the rows were already checked once, and a trigger would send notices or start jobs again.
    await tx`set local session_replication_role = replica`;
    // The updates fill some tables with starting rows. Those give way to the saved ones.
    await tx.unsafe(`truncate ${[...present.keys()].filter((name) => name.startsWith("public.")).map((name) => tableSql("public", name.slice(7))).join(", ")}`);
    for (const table of manifest.tables) {
      if (!table.rows) continue;
      const into = await tx.unsafe(`copy ${tableSql(table.schema, table.table)} (${columnsSql(table.columns)}) from stdin`).writable();
      const failed = new Promise((_, reject) => into.once("error", reject));
      failed.catch(() => {});
      for await (const bytes of backup.tableBytes(table)) if (!into.write(Buffer.from(bytes))) await Promise.race([new Promise((resolve) => into.once("drain", resolve)), failed]);
      await Promise.race([new Promise((resolve) => { into.once("finish", resolve); into.end(); }), failed]);
      const [{ rows }] = await tx.unsafe(`select count(*)::int as rows from ${tableSql(table.schema, table.table)}`);
      if (rows !== table.rows) throw new Error(`${table.schema}.${table.table}: ${rows} rows arrived instead of ${table.rows}.`);
    }
    for (const item of manifest.sequences) await tx`select setval(${tableSql(item.schema, item.name)}::regclass, ${item.value}::bigint)`;
    for (const bucket of manifest.buckets) await tx`insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) select id, name, public, file_size_limit, allowed_mime_types from jsonb_populate_record(null::storage.buckets, ${tx.json(bucket)}) on conflict (id) do nothing`;
  });
}

export async function restoreFiles(backup, { url, serviceKey, send = fetch }) {
  let sent = 0;
  for (const item of backup.manifest.files) {
    const bytes = await backup.file(item);
    const path = item.name.split("/").map(encodeURIComponent).join("/");
    const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": item.type || "application/octet-stream", "x-upsert": "true", ...(item.cache ? { "cache-control": item.cache } : {}) };
    const answer = await send(`${url}/storage/v1/object/${encodeURIComponent(item.bucket)}/${path}`, { method: "POST", headers, body: bytes, signal: AbortSignal.timeout(120_000) });
    if (!answer.ok) throw new Error(`The new project refused file ${sent + 1} of ${backup.manifest.files.length} (${answer.status}).`);
    await answer.body?.cancel(); sent += 1;
  }
  return sent;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name) => { const at = process.argv.indexOf(`--${name}`); return at < 0 ? "" : process.argv[at + 1] || ""; };
  const need = (name) => { const value = process.env[name]?.trim(); if (!value) { console.error(`Missing setting: ${name}`); process.exit(2); } return value; };
  const date = option("date"); const keyFile = option("key");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !keyFile) { console.error("Usage: node scripts/backup/restore-backup.mjs --date YYYY-MM-DD --key <backup-private-key.pem> [--database] [--files]"); process.exit(2); }
  try {
    const store = backupStore({ endpoint: need("NXQ_BACKUP_S3_ENDPOINT"), bucket: need("NXQ_BACKUP_S3_BUCKET"), keyId: need("NXQ_BACKUP_S3_KEY_ID"), secret: need("NXQ_BACKUP_S3_SECRET") });
    const backup = await openBackup({ store, privateKey: await readPrivateKey(fs.readFileSync(keyFile, "utf8")), date });
    const seen = await checkBackup(backup, store);
    console.log(`Backup of ${backup.manifest.taken_at}: ${seen.tables} tables, ${seen.rows} rows and ${seen.files} files open and are complete.`);
    if (seen.missing.length) { console.error(`${seen.missing.length} file(s) are not in this backup.`); process.exitCode = 1; backup.manifest.files = backup.manifest.files.filter((item) => !seen.missing.includes(item)); }
    if (process.argv.includes("--database")) {
      const sql = postgres(need("NXQ_RESTORE_DB_URL"), { max: 1, onnotice: () => {} });
      try { await restoreDatabase(backup, sql); console.log("The database is back. Every table has the same number of rows as in the backup."); } finally { await sql.end(); }
    }
    if (process.argv.includes("--files")) console.log(`${await restoreFiles(backup, { url: need("NXQ_RESTORE_SUPABASE_URL").replace(/\/+$/, ""), serviceKey: need("NXQ_RESTORE_SERVICE_ROLE_KEY") })} files uploaded.`);
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exit(1); }
}
