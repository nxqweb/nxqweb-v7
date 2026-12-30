// Sends a store picture (product, logo, background, custom page) the safe way: into the client's private folder, through the virus check, and only then into the store.
// The browser never puts anything in a public folder and never decides that a picture is fine; the server does both. Guide: docs/PHOTO_SAFETY_GATE.md.
import { isStaffSide } from "./staffConfig.ts";
import { whyNot } from "./whyNot.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanPhoto } from "./photoPrivacy.ts";
import { authorizeStorageUpload, cancelStorageUpload, completeStorageUpload } from "./storageUploadAuthorization.ts";
import { uploadDeniedFromError } from "./uploadDenied.ts";

export type StorePhotoPurpose = "product" | "logo" | "background" | "page";
export type StorePhotoState = "checking" | "live" | "caught" | "unusable" | "not_needed";
export type StorePhotoCheck = { fileId: string; state: StorePhotoState; fileName: string; publicUrl: string | null; createdAt: string; delayed: boolean };
type SendResult = { ok: true; fileId: string } | { ok: false; message: string };

const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
export const MAX_STORE_PHOTO_BYTES = 8 * 1024 * 1024;

/** Uploads and registers one picture. Afterwards it waits for its check and nobody can see it yet. */
export async function sendStorePhoto(client: SupabaseClient, clientId: string, original: File, place: { purpose: StorePhotoPurpose; productId?: string; overlay?: number }): Promise<SendResult> {
  const file = await cleanPhoto(original);
  const extension = EXTENSION[file.type];
  if (!extension || file.size < 1 || file.size > MAX_STORE_PHOTO_BYTES) return { ok: false, message: "That photo was not accepted. Use a JPG, PNG, WEBP or GIF picture under 8 MB." };
  const path = `${clientId}/store-photos/${crypto.randomUUID()}.${extension}`;
  let ticketId: string;
  try {
    ticketId = await authorizeStorageUpload(client, "client-files", path, file);
  } catch (caught) {
    return { ok: false, message: uploadDeniedFromError(caught) ?? "Picture upload is not available under the current account limits or billing state." };
  }
  // The client may not remove files from the private folder, and does not have to: a picture that was never registered is never shown to anyone.
  const stored = await client.storage.from("client-files").upload(path, file, { cacheControl: "3600", upsert: false, contentType: file.type });
  if (stored.error) {
    await cancelStorageUpload(client, ticketId);
    return { ok: false, message: "The picture could not be uploaded. Your store was not changed." };
  }
  try {
    await completeStorageUpload(client, ticketId);
  } catch {
    await cancelStorageUpload(client, ticketId);
    return { ok: false, message: "The upload could not be finished. Your store was not changed." };
  }
  const registered = await client.rpc("current_client_register_store_photo", {
    target_storage_path: path, target_file_name: safeName(original.name, extension), target_file_type: file.type, target_file_size: file.size,
    target_purpose: place.purpose, target_product_id: place.productId ?? null, target_overlay: place.purpose === "background" ? place.overlay ?? 0 : null,
  });
  const fileId = (registered.data as { file_id?: unknown } | null)?.file_id;
  if (registered.error || typeof fileId !== "string") return { ok: false, message: registerMessage(registered.error?.message) };
  return { ok: true, fileId };
}

/** Asks for the check of any upload of this client right away. "checking" means: not done yet, it goes on by itself within a few minutes. */
export async function checkUpload(client: SupabaseClient, fileId: string): Promise<StorePhotoState> {
  if (isStaffSide(client)) return "checking"; // a staff photo is checked by the next round, a few minutes later at most
  try {
    const result = await client.functions.invoke("check-my-upload", { body: { client_file_id: fileId } });
    const state = (result.data as { state?: unknown } | null)?.state;
    return !result.error && (state === "live" || state === "caught" || state === "unusable" || state === "not_needed") ? state : "checking"; // a website file answers "released"; its own page shows that
  } catch { return "checking"; }
}

/** Pictures still being checked and pictures that were not used, newest first; null when it could not be asked. */
export async function listStorePhotos(client: SupabaseClient, purpose: StorePhotoPurpose, productId?: string): Promise<StorePhotoCheck[] | null> {
  const result = await client.rpc("list_my_store_photos", { target_purpose: purpose, target_product_id: productId ?? null });
  return result.error ? null : readStorePhotos(result.data);
}

export async function hideStorePhotoNotice(client: SupabaseClient, fileId: string): Promise<boolean> {
  return !(await client.rpc("hide_my_store_photo_notice", { target_file_id: fileId })).error;
}

export function readStorePhotos(value: unknown): StorePhotoCheck[] {
  const states: StorePhotoState[] = ["checking", "live", "caught", "unusable", "not_needed"];
  return (Array.isArray(value) ? value : []).flatMap((row) => {
    const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
    const state = states.find((known) => known === item.state);
    if (typeof item.file_id !== "string" || !state) return [];
    return [{ fileId: item.file_id, state, fileName: typeof item.file_name === "string" ? item.file_name : "Your picture", publicUrl: typeof item.public_url === "string" ? item.public_url : null,
      createdAt: typeof item.created_at === "string" ? item.created_at : "", delayed: item.delayed === true }];
  });
}

/** What the client reads about one picture. No scare words: a caught file did no harm, it is locked and the store never showed it. */
export function storePhotoWords(check: Pick<StorePhotoCheck, "state" | "delayed">): { title: string; text: string } {
  if (check.state === "caught") return { title: "We blocked this file", text: "Our safety check stopped it, so it is locked and not in your store. Nothing else changed. Your notifications say why and what to do." };
  if (check.state === "unusable") return { title: "This picture could not be used", text: "The file is damaged or not the kind of picture it says it is. Save it again as a JPG or PNG and upload that." };
  if (check.delayed) return { title: "Still being checked", text: "The safety check is taking longer than usual. We keep trying, and the picture shows up by itself once it passes. No need to upload it again." };
  return { title: "Being checked", text: "Every picture gets a quick safety check first. It shows up by itself, most of the time within a minute or two." };
}

function safeName(name: string, extension: string) {
  const cleaned = name.replace(/[/\\]/g, "-").trim().slice(0, 200);
  return cleaned || `picture.${extension}`;
}

function registerMessage(reason: string | undefined) {
  const text = reason ?? "";
  if (/up to 8 images/i.test(text)) return "A product can have up to 8 pictures, counting the ones still being checked.";
  if (/Create your store first/i.test(text)) return "Create your store first, then add your logo and background.";
  if (/Product was not found/i.test(text)) return "This product is not there any more. Refresh the page and try again.";
  return whyNot({ message: text }, "The picture was uploaded but could not be added to your store. Please try again.");
}
