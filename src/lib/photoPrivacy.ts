// Takes the hidden details (the place, the phone, the date) out of a photo before it leaves this device. The server does the same once more, with the same code
// (supabase/functions/_shared/photo-privacy.mjs), so this is the first of two locks: a place somebody lives never even reaches us.
import { removePhotoDetails } from "../../supabase/functions/_shared/photo-privacy.mjs";

/** The same picture without its hidden details. A file that is no photo, has nothing hidden, or cannot be read comes back untouched. Never throws. */
export async function cleanPhoto(file: File): Promise<File> {
  try {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) return file;
    const cleaned = removePhotoDetails(new Uint8Array(await file.arrayBuffer()));
    return cleaned?.changed ? new File([cleaned.bytes], file.name, { type: cleaned.kind, lastModified: Date.now() }) : file;
  } catch { return file; }
}
