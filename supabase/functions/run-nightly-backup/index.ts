// Every night: a locked copy of the database and of every uploaded file, in a storage account that is not Supabase.
// It sleeps (answers "not set up") until the five backup settings below exist. It only reads from the database and the file storage.
// The timer calls it a few times a night: the first call saves the database, that call and the next ones save files until none are left.
// How it is locked and what is left out: ../_shared/backup-core.mjs. Bringing a backup back: scripts/backup/restore-backup.mjs and docs/BACKUP_AND_RESTORE.md.
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@4.3.0";
import { constantTimeEqual } from "../_shared/constant-time-equal.ts";
import {
  backupFolder, backupStore, columnsSql, countRows, fileName, lock, lockJson, manifestName, partName, partPacker,
  readPublicKey, SIGN_IN_TABLES, SKIPPED_TABLES, squeeze, tableSql,
} from "../_shared/backup-core.mjs";

const workerName = "run-nightly-backup";
const FILE_SECONDS = 75; // stop starting new files after this, so the platform never cuts a run off halfway
type StoredFile = { bucket: string; name: string; version: string; size: number; type: string; cache: string };
type SavedTable = { schema: string; table: string; columns: string[]; rows: number; pieces: number[][] };

const setting = (name: string) => Deno.env.get(name)?.trim() || "";
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function storedFiles(sql: postgres.Sql | postgres.TransactionSql): Promise<StoredFile[]> {
  const rows = await sql`select to_jsonb(o) as o from storage.objects o order by o.bucket_id, o.name`;
  return rows.map((row) => row.o).filter((o) => !o.is_delete_marker && !o.archived_at).map((o) => ({
    bucket: o.bucket_id, name: o.name, version: String(o.version || o.metadata?.eTag || o.updated_at || o.created_at || ""),
    size: Number(o.metadata?.size || 0), type: String(o.metadata?.mimetype || ""), cache: String(o.metadata?.cacheControl || ""),
  }));
}

async function saveDatabase(sql: postgres.Sql, store: ReturnType<typeof backupStore>, key: CryptoKey, date: string) {
  const takenAt = new Date().toISOString();
  const folder = `${backupFolder(date)}/${takenAt.replace(/[^0-9]/g, "")}`;
  // One read-only snapshot: every table is from the same moment, however long the upload takes.
  return await sql.begin("isolation level repeatable read read only", async (tx) => {
    // Generated columns are left out because the database fills them in by itself. A table the server may not read stops the backup, so it is never half a copy without a word.
    const found = await tx`
      select n.nspname as schema, c.relname as table, array_agg(a.attname::text order by a.attnum) as columns
      from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
      where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
        and ((n.nspname = 'public' and c.relname <> all(${Object.keys(SKIPPED_TABLES)})) or (n.nspname = 'auth' and c.relname = any(${[...SIGN_IN_TABLES]})))
      group by 1, 2 order by 1, 2`;
    const packer = partPacker(async (number: number, bytes: Uint8Array) => {
      const name = partName(folder, number);
      await store.put(name, await lock(key, name, await squeeze(bytes)));
    });
    const tables: SavedTable[] = [];
    for (const { schema, table, columns } of found) {
      const saved: SavedTable = { schema, table, columns, rows: 0, pieces: [] };
      const stream = await tx.unsafe(`copy ${tableSql(schema, table)} (${columnsSql(columns)}) to stdout`).readable();
      for await (const chunk of stream) { saved.rows += countRows(chunk); await packer.add(saved.pieces, chunk); }
      tables.push(saved);
    }
    const parts = await packer.finish();
    const sequences = await tx`select schemaname as schema, sequencename as name, last_value::text as value from pg_sequences where schemaname = 'public' and last_value is not null`;
    const buckets = (await tx`select to_jsonb(b) as b from storage.buckets b order by b.id`).map((row) => row.b);
    const [version] = await tx`select to_regclass('supabase_migrations.schema_migrations') is not null as known`;
    const migration = version.known ? (await tx`select max(version) as latest from supabase_migrations.schema_migrations`)[0].latest : null;
    const files = await storedFiles(tx);
    // The manifest goes last. Without it there is no backup for this day, and the next call starts over.
    await store.put(manifestName(date), await lockJson(key, manifestName(date), { format: 1, date, taken_at: takenAt, folder, parts, migration, tables, left_out: SKIPPED_TABLES, sequences: [...sequences], buckets, files }));
    return { tables: tables.length, rows: tables.reduce((sum, item) => sum + item.rows, 0), parts };
  });
}

async function saveFiles(files: StoredFile[], store: ReturnType<typeof backupStore>, key: CryptoKey, date: string, stopAt: number) {
  const have = await store.list(`files/${date.slice(0, 7)}/`);
  let saved = 0; let failed = 0; let left = 0;
  for (const file of files) {
    const name = await fileName(date, file);
    if (have.has(name)) continue;
    if (Date.now() > stopAt) { left += 1; continue; }
    const path = file.name.split("/").map(encodeURIComponent).join("/");
    const serviceKey = setting("SUPABASE_SERVICE_ROLE_KEY");
    try {
      const answer = await fetch(`${setting("SUPABASE_URL")}/storage/v1/object/${encodeURIComponent(file.bucket)}/${path}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, signal: AbortSignal.timeout(60_000) });
      if (!answer.ok) { await answer.body?.cancel(); failed += 1; continue; }
      await store.put(name, await lock(key, name, new Uint8Array(await answer.arrayBuffer())));
      saved += 1;
    } catch { failed += 1; } // one bad file never stops the others; it is counted and tried again on the next call
  }
  return { saved, failed, left };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return response({ ok: false, error: "Method not allowed." }, 405);
  const workerToken = setting("NXQ_AUTOMATION_WORKER_TOKEN");
  if (!workerToken || !(await constantTimeEqual(req.headers.get("x-nxq-worker-token") || "", workerToken))) return response({ ok: false, error: "Unauthorized." }, 401);

  const place = { endpoint: setting("NXQ_BACKUP_S3_ENDPOINT"), bucket: setting("NXQ_BACKUP_S3_BUCKET"), keyId: setting("NXQ_BACKUP_S3_KEY_ID"), secret: setting("NXQ_BACKUP_S3_SECRET") };
  const publicKey = setting("NXQ_BACKUP_PUBLIC_KEY");
  if (!publicKey || Object.values(place).some((value) => !value)) return response({ ok: false, configured: false, error: "Nightly backups are not set up yet." }, 503);

  const started = Date.now();
  const date = new Date(started).toISOString().slice(0, 10);
  const admin = createClient(setting("SUPABASE_URL"), setting("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  const note = async (status: string, metadata: Record<string, unknown>, problem: string | null) => {
    await admin.rpc("record_worker_heartbeat", { target_worker_key: workerName, target_execution_target: "scheduler", target_status: status, target_metadata: { backup_date: date, ...metadata }, target_last_error: problem });
  };
  const sql = postgres(setting("SUPABASE_DB_URL"), { max: 1, prepare: false, idle_timeout: 5, connect_timeout: 15, onnotice: () => {} });
  let step = "reading the settings";
  try {
    const key = await readPublicKey(publicKey);
    const store = backupStore(place);
    step = "reaching the backup storage";
    const already = (await store.list(manifestName(date))).has(manifestName(date));
    step = "saving the database";
    const database = already ? null : await saveDatabase(sql, store, key, date);
    step = "saving the files";
    const all = await storedFiles(sql);
    const files = await saveFiles(all, store, key, date, started + FILE_SECONDS * 1000);
    const complete = files.failed === 0 && files.left === 0;
    const result = { database: already ? "already_saved" : "saved", ...database, files_total: all.length, files_saved: files.saved, files_failed: files.failed, files_left: files.left, complete };
    await note(files.failed ? "degraded" : "healthy", result, files.failed ? `${files.failed} file(s) could not be copied.` : null);
    return response({ ok: true, date, ...result });
  } catch (error) {
    // The step, the kind of error and the storage status only: a database message can quote a client's data.
    const message = error instanceof Error && error.message.startsWith("Backup storage") ? error.message : `Stopped while ${step} (${(error as { code?: string })?.code || (error instanceof Error ? error.name : "unknown")}).`;
    await note("error", { step }, message);
    return response({ ok: false, date, error: message }, 500);
  } finally {
    await sql.end({ timeout: 5 }).catch(() => {});
  }
});
