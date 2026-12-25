// The safety check of ONE uploaded file, from "somebody sent it" to "it may be used" or "it is locked". Guide: docs/PHOTO_SAFETY_GATE.md.
// Used by scan-client-file (every two minutes, everything that waits) and check-my-upload (right after a client's own upload), so there is one set of rules.
//
// Order, and why: 1. the virus check sees the file exactly as it arrived. 2. The hidden details of a photo (place, phone, date) are taken out. 3. Any text in the file or in
// those details is searched for orders to an AI. 4. Only then is a clean picture copied to where shoppers can see it, and only the cleaned copy.
// A file that is caught is replaced by a scrambled copy that no program can open or run. Whatever goes wrong on the way, the file simply stays closed and is tried again.
import { checkForHiddenInstructions } from "./hidden-instructions.mjs";
import { requirePublicHttpsUrl } from "./outbound-security.ts";
import { photoKind, removePhotoDetails } from "./photo-privacy.mjs";

type Row = Record<string, unknown>;
type Result<T> = { data: T | null; error: { message: string; code?: string } | null };
type Bucket = {
  download(path: string): Promise<Result<Blob>>;
  upload(path: string, body: Uint8Array, options: { contentType: string; upsert: boolean; cacheControl?: string }): Promise<Result<unknown>>;
  remove(paths: string[]): Promise<Result<unknown>>;
  getPublicUrl(path: string): { data: { publicUrl: string } };
};
type Query = PromiseLike<Result<Row>> & { eq(column: string, value: unknown): Query; is(column: string, value: unknown): Query; single(): PromiseLike<Result<Row>>; maybeSingle(): PromiseLike<Result<Row>> };
/** The few parts of the Supabase client this file uses, so the tests can hand in a pretend one. */
export type CheckClient = {
  rpc(name: string, args?: Row): PromiseLike<Result<unknown>>;
  from(table: string): { select(columns: string): Query; update(values: Row): Query };
  storage: { from(bucket: string): Bucket };
};
export type ScanClaim = { id: string; client_file_id: string; client_id: string };
export type CheckOutcome = { ok: boolean; scan_id: string; client_file_id: string; state: string; error?: string };

const PRIVATE_BUCKET = "client-files";
const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const LOCKED_NOTE = "LOCKED BY THE TERIUM SAFETY CHECK. This file was caught and scrambled on purpose. It cannot be opened or run. Remove it on the Client files page.\n";

const optionalSecret = (name: string) => Deno.env.get(name)?.trim() || "";
const startsWith = (bytes: Uint8Array, text: string) => [...text].every((letter, index) => bytes[index] === letter.charCodeAt(0));

export async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
}

/** What the file really is, from its first bytes. The name and type somebody typed are never trusted. */
export function realType(bytes: Uint8Array, claimed: string): string {
  const photo = photoKind(bytes);
  if (photo) return photo;
  if (startsWith(bytes, "%PDF-")) return "application/pdf";
  if (startsWith(bytes, "PK\u0003\u0004")) return "application/vnd.openxmlformats-officedocument";
  return /^image\//.test(claimed) || !claimed ? "text/plain" : claimed; // a "picture" that is no picture is read as text
}

/** A caught file as harmless text: a note, then every byte changed. No program, viewer or phone recognizes it any more. */
export function scrambleCaughtFile(bytes: Uint8Array): Uint8Array {
  const note = new TextEncoder().encode(LOCKED_NOTE);
  const out = new Uint8Array(note.length + bytes.length);
  out.set(note);
  for (let index = 0; index < bytes.length; index += 1) out[note.length + index] = bytes[index] ^ 0xa5;
  return out;
}

async function askVirusCheck(fileId: string, fileName: string, fileType: string, bytes: Uint8Array, checksum: string) {
  const endpoint = optionalSecret("NXQ_MALWARE_SCAN_ADAPTER_URL"), token = optionalSecret("NXQ_MALWARE_SCAN_ADAPTER_TOKEN");
  if (!endpoint || !token) throw new Error("Malware scanner adapter is not configured.");
  const safeEndpoint = requirePublicHttpsUrl(endpoint, "Malware scanner adapter URL");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const form = new FormData();
    form.set("file", new Blob([bytes as unknown as ArrayBuffer], { type: fileType || "application/octet-stream" }), fileName);
    form.set("sha256", checksum);
    form.set("client_file_id", fileId);
    const res = await fetch(safeEndpoint.toString(), { method: "POST", redirect: "error", headers: { Authorization: `Bearer ${token}` }, body: form, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`Malware scanner adapter failed (${res.status}).`);
    let parsed: unknown = null;
    try { parsed = JSON.parse(text); } catch { /* handled below: anything unreadable is no answer */ }
    const answer = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Row : {};
    if (!["clean", "suspicious", "infected"].includes(String(answer.status || ""))) throw new Error("Malware scanner adapter returned an unsupported result.");
    return {
      status: String(answer.status),
      reference: typeof answer.provider_reference === "string" ? answer.provider_reference : null,
      findings: answer.findings && typeof answer.findings === "object" && !Array.isArray(answer.findings) ? answer.findings as Row : {},
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function recordVirusCheckHealth(admin: CheckClient, error: string | null) {
  const now = new Date().toISOString();
  const update = await admin.from("nxq_provider_connections")
    .update({ status: error ? "error" : "healthy", last_checked_at: now, last_success_at: error ? undefined : now, last_error: error ? error.slice(0, 500) : null, updated_at: now })
    .eq("provider_key", "malware_scan").eq("scope_type", "global").is("scope_id", null);
  if (update.error) console.error("Failed to persist malware provider health", update.error.message);
}

/** Where the cleaned copy of a store picture goes. The name is ours (the file's id), never the one that was sent. */
export function publicPlace(clientId: string, fileId: string, purpose: string, productId: string | null, kind: string): { bucket: string; path: string } | null {
  const extension = EXTENSION[kind], id = fileId.toLowerCase();
  if (!extension) return null;
  if (purpose === "product") return productId ? { bucket: "commerce-product-images", path: `${clientId}/${productId}/${id}.${extension}` } : null;
  if (purpose === "logo" || purpose === "background") return { bucket: "commerce-website-content", path: `${clientId}/branding/${purpose}-${id.replace(/-/g, "")}.${extension}` };
  if (purpose === "page") return { bucket: "commerce-website-content", path: `${clientId}/custom-page/${id}.${extension}` };
  return null;
}

async function store(admin: CheckClient, bucket: string, path: string, bytes: Uint8Array, contentType: string) {
  const saved = await admin.storage.from(bucket).upload(path, bytes, { contentType, upsert: true, cacheControl: "3600" });
  if (saved.error) throw new Error(`The checked copy could not be stored: ${saved.error.message}`);
}

async function discard(admin: CheckClient, bucket: string, path: string) {
  const removed = await admin.storage.from(bucket).remove([path]);
  if (removed.error) console.error("A copy that is not needed could not be removed yet", removed.error.message);
}

/** Runs the whole check for a claimed file and records the result. Never throws: a failure is recorded and the file stays closed. */
export async function checkOneFile(admin: CheckClient, scan: ScanClaim): Promise<CheckOutcome> {
  const done = (state: string, error?: string): CheckOutcome => ({ ok: !error, scan_id: scan.id, client_file_id: scan.client_file_id, state, ...(error ? { error } : {}) });
  let asked = false, answered = false;
  let placed: { bucket: string; path: string } | null = null; // a copy made in this run; taken back when the result could not be recorded
  try {
    const found = await admin.from("client_files").select("id,client_id,bucket_id,storage_path,file_name,file_type,file_size,status").eq("id", scan.client_file_id).eq("client_id", scan.client_id).single();
    if (found.error || !found.data) throw new Error(found.error?.message || "Client file record not found.");
    const file = found.data;
    if (file.status === "deleted") throw new Error("Deleted client files are not scannable.");
    const path = String(file.storage_path), name = String(file.file_name || "file"), claimed = String(file.file_type || "").toLowerCase();
    const bucket = String(file.bucket_id || PRIVATE_BUCKET);

    const maxBytes = Number(optionalSecret("NXQ_FILE_SCAN_MAX_BYTES") || 25 * 1024 * 1024);
    if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > 100 * 1024 * 1024) throw new Error("NXQ_FILE_SCAN_MAX_BYTES must be a positive integer no larger than 100 MiB.");
    if (file.file_size != null && Number(file.file_size) > maxBytes) throw new Error(`File exceeds the configured scan limit of ${maxBytes} bytes.`);
    const download = await admin.storage.from(bucket).download(path);
    if (download.error || !download.data) throw new Error(download.error?.message || "Private file could not be downloaded for scanning.");
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error(`Downloaded file exceeds the configured scan limit of ${maxBytes} bytes.`);

    // 1. viruses, on the untouched file
    const checksum = await sha256Hex(bytes);
    asked = true;
    const virus = await askVirusCheck(scan.client_file_id, name, claimed, bytes, checksum);
    answered = true;

    // 2. hidden details of a photo, 3. orders to an AI
    const kind = realType(bytes, claimed);
    const cleaned = virus.status === "clean" && EXTENSION[kind] ? removePhotoDetails(bytes) : null;
    const orders = virus.status === "clean" ? await checkForHiddenInstructions(bytes, kind, name, cleaned?.dropped ?? []) : null;
    const status = orders?.reasons.length ? "suspicious" : virus.status;
    const findings: Row = { ...virus.findings, ...(orders ? { hidden_instructions: orders.reasons, instruction_check: orders.checked } : {}) };
    if (EXTENSION[kind] && !cleaned && virus.status === "clean") findings.photo_details = "could not be read"; // never published by the site builder, which cleans once more

    const wanted = await admin.from("store_photo_uploads").select("purpose,product_id").eq("client_file_id", scan.client_file_id).maybeSingle();
    if (wanted.error) throw new Error(wanted.error.message);

    // 4. where the result goes
    let photo: Row | null = null, stored = checksum;
    if (status !== "clean") {
      const lockedPath = `${scan.client_id}/locked/${scan.client_file_id}.locked`;
      // Without the scrambled copy the file is still caught and still closed to everyone, so a storage hiccup must not stop it from being recorded.
      try {
        await store(admin, PRIVATE_BUCKET, lockedPath, scrambleCaughtFile(bytes), "text/plain");
        placed = { bucket: PRIVATE_BUCKET, path: lockedPath };
        photo = { locked_path: lockedPath };
      } catch (error) { console.error("A caught file could not be scrambled; it stays locked", error instanceof Error ? error.message : ""); }
    } else if (wanted.data) {
      const place = cleaned && publicPlace(scan.client_id, scan.client_file_id, String(wanted.data.purpose), wanted.data.product_id ? String(wanted.data.product_id) : null, cleaned.kind);
      if (cleaned && place) {
        await store(admin, place.bucket, place.path, cleaned.bytes, cleaned.kind);
        placed = place;
        stored = await sha256Hex(cleaned.bytes);
        photo = { usable: true, kind: cleaned.kind, size: cleaned.bytes.length, location_removed: cleaned.location, public_bucket: place.bucket, public_path: place.path, public_url: admin.storage.from(place.bucket).getPublicUrl(place.path).data.publicUrl };
      } else photo = { usable: false };
    } else if (cleaned && (cleaned.changed || cleaned.kind !== claimed)) {
      const folder = path.slice(0, path.lastIndexOf("/") + 1), base = path.slice(folder.length).replace(/\.[A-Za-z0-9]{1,5}$/, "") || "photo";
      const privatePath = `${folder}${base}.checked.${EXTENSION[cleaned.kind]}`;
      await store(admin, PRIVATE_BUCKET, privatePath, cleaned.bytes, cleaned.kind);
      placed = { bucket: PRIVATE_BUCKET, path: privatePath };
      stored = await sha256Hex(cleaned.bytes);
      photo = { usable: true, kind: cleaned.kind, size: cleaned.bytes.length, location_removed: cleaned.location, private_path: privatePath };
    }

    const finished = await admin.rpc("finish_client_file_check", {
      target_scan_id: scan.id, target_status: status, target_provider_key: optionalSecret("NXQ_MALWARE_SCAN_PROVIDER_KEY") || "malware-scan-adapter", target_provider_reference: virus.reference,
      target_content_sha256: stored, target_findings: findings, target_photo: photo,
    });
    if (finished.error) throw new Error(finished.error.message);
    const result = (finished.data && typeof finished.data === "object" ? finished.data : {}) as { state?: string; keep_public?: boolean };
    // Recorded. From here on nothing may count as a failed check; what cannot be removed now is removed by removeLeftovers() in the next run.
    if (photo?.public_path && !result.keep_public && placed) await discard(admin, placed.bucket, placed.path);
    if (photo?.locked_path || photo?.private_path || (wanted.data && status === "clean")) await discard(admin, PRIVATE_BUCKET, path);
    await recordVirusCheckHealth(admin, null);
    return done(String(result.state || status));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Client file scan failed.";
    if (asked && !answered) await recordVirusCheckHealth(admin, message);
    const failed = await admin.rpc("fail_client_file_security_scan", { target_scan_id: scan.id, target_error: message });
    // When even this is refused, the result may have been recorded after all and only its answer got lost: then the copy is in use and must stay. A new try overwrites it.
    if (failed.error) console.error("Failed to persist file scan failure", failed.error.message);
    else if (placed) await discard(admin, placed.bucket, placed.path);
    return done("waiting", message);
  }
}

/** Originals whose cleaned or scrambled copy took over but which could not be removed at the time. */
export async function removeLeftovers(admin: CheckClient): Promise<{ ok: boolean; removed: number; error?: string }> {
  const listed = await admin.rpc("nxq_leftover_upload_copies");
  if (listed.error) return { ok: false, removed: 0, error: listed.error.message };
  const paths = (Array.isArray(listed.data) ? listed.data as Row[] : []).map((row) => String(row.object_path || "")).filter(Boolean);
  if (!paths.length) return { ok: true, removed: 0 };
  const removed = await admin.storage.from(PRIVATE_BUCKET).remove(paths);
  return removed.error ? { ok: true, removed: 0, error: removed.error.message } : { ok: true, removed: paths.length };
}

export function readClaim(value: unknown): ScanClaim | null {
  let claim = typeof value === "string" ? JSON.parse(value) : value;
  if (Array.isArray(claim)) claim = claim[0] ?? null;
  if (claim == null) return null;
  const row = claim as Partial<ScanClaim>;
  if (!row.id || !row.client_file_id || !row.client_id) throw new Error("File scan claim is missing required identifiers.");
  return { id: String(row.id), client_file_id: String(row.client_file_id), client_id: String(row.client_id) };
}

export const virusCheckConfigured = () => Boolean(optionalSecret("NXQ_MALWARE_SCAN_ADAPTER_URL") && optionalSecret("NXQ_MALWARE_SCAN_ADAPTER_TOKEN"));
