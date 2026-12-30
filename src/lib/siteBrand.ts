// The client's LOGO and BACKGROUND card for the Business website (plan: docs/BUSINESS_SITE_BRAND_PLAN.md): the pure rules and parsing the card needs.
// Text and number work only: nothing here calls the database or storage. The card, its database connection and the two pages that show it are a parked patch
// (docs/drafts/patches/15_portal_brand.patch) until draft migration 15 is applied; the rules live here so they are tested now and the screen is quick to switch on.
// Reuses the store's tested logo and background rules (logoRules.ts, backgroundRules.ts) and the photo scan wording (sitePhotos.ts).
import { backgroundCanContinue, backgroundKind, backgroundSizeAdvice, backgroundStoredSize, type BackgroundKind } from "./backgroundRules.ts";
import { logoCanContinue, logoSizeAdvice, logoStoredSize } from "./logoRules.ts";
import { scanLabel } from "./sitePhotos.ts";

export type BrandKind = "logo" | "background";
export type BackgroundMode = "none" | "image" | "aurora" | "grid" | "spotlight";
export type BrandPicture = { fileId: string; fileName: string; storagePath: string; scanStatus: string; released: boolean; ownerHidden: boolean };
export type SiteBrand = { clientId: string | null; logo: BrandPicture | null; background: BrandPicture | null; logoShowName: boolean; backgroundMode: BackgroundMode };
export type SiteBrandGateway = {
  list(): Promise<SiteBrand>;
  save(kind: BrandKind, fileId: string): Promise<void>;
  remove(kind: BrandKind): Promise<void>;
  saveSettings(input: { logoShowName?: boolean; backgroundMode?: BackgroundMode }): Promise<void>;
};

export const MAX_PICK_BYTES = 25 * 1024 * 1024; // what a client may pick; the picture is shrunk before upload
export const MAX_PUBLISH_BYTES = 8 * 1024 * 1024; // what the website builder will publish (supabase/functions/_shared/site-brand.mjs)

// The choices, in the order shown. "image" is "my own picture" and only works once a background picture is saved.
export const BACKGROUND_CHOICES: { mode: BackgroundMode; label: string; hint: string }[] = [
  { mode: "none", label: "Keep the normal look", hint: "Your theme's own calm background." },
  { mode: "aurora", label: "Soft glow", hint: "Gentle blends of your theme's colors. We make it for you." },
  { mode: "grid", label: "Fine grid", hint: "A light, tidy grid. We make it for you." },
  { mode: "spotlight", label: "Spotlight", hint: "A soft light from the top. We make it for you." },
  { mode: "image", label: "My own picture", hint: "A picture you upload. We soften it so your text stays easy to read." },
];
const modes = BACKGROUND_CHOICES.map((choice) => choice.mode as string);

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

function pictureFromRow(raw: unknown, clientId: string | null): BrandPicture | null {
  if (!isRecord(raw)) return null;
  const fileId = typeof raw.file_id === "string" && uuid.test(raw.file_id) ? raw.file_id : "";
  const path = text(raw.storage_path, 400);
  // Only a file inside the client's OWN folder is ever used for a preview; anything else is ignored.
  const ownFolder = Boolean(clientId) && path.startsWith(`${clientId}/`) && !path.includes("..") && !path.includes("\\") && !path.includes("//");
  if (!fileId || !ownFolder) return null;
  return { fileId, fileName: text(raw.file_name, 255), storagePath: path, scanStatus: text(raw.scan_status, 30) || "pending", released: raw.released === true, ownerHidden: raw.owner_hidden === true };
}

// What the database returned for the signed-in client, re-checked. Anything odd gives the plain, empty state.
export function brandFromRow(raw: unknown): SiteBrand {
  const row = isRecord(raw) ? raw : {};
  const clientId = typeof row.client_id === "string" && uuid.test(row.client_id) ? row.client_id : null;
  const settings = isRecord(row.settings) ? row.settings : {};
  const mode = typeof settings.background_mode === "string" && modes.includes(settings.background_mode) ? (settings.background_mode as BackgroundMode) : "none";
  return { clientId, logo: pictureFromRow(row.logo, clientId), background: pictureFromRow(row.background, clientId), logoShowName: settings.logo_show_name !== false, backgroundMode: mode };
}

// Plain words for where a saved picture is. A picture the owner hid is said so; otherwise the same scan wording as the photo list.
export function pictureStatus(picture: Pick<BrandPicture, "scanStatus" | "released" | "ownerHidden">) {
  if (picture.ownerHidden) return { text: "Hidden for now by your Terium team. Message us if you think this is a mistake.", tone: "bad" as const };
  const state = scanLabel(picture);
  if (state.tone === "ok") return { text: "Ready. It shows on your website the next time your site is updated.", tone: "ok" as const };
  return state;
}

// Why a picked file cannot be used, in plain words (empty string = fine). Logos and backgrounds accept PNG, JPG and WebP only (no SVG for now).
export function brandProblem(file: { name: string; type: string; size: number }): string {
  if (/svg/i.test(`${file.type} ${file.name}`)) return "SVG pictures are not supported here yet. Please use a PNG, JPG or WebP picture.";
  if (!pictureKindOf(file)) return `${file.name}: choose a PNG, JPG or WebP picture. On an iPhone, Settings > Camera > Formats > Most Compatible gives you JPG photos.`;
  if (file.size < 1) return `${file.name}: this file is empty.`;
  if (file.size > MAX_PICK_BYTES) return `${file.name}: this picture is larger than 25 MB.`;
  return "";
}

// What kind of picture a chosen file is (PNG, JPG or WebP), or null. SVG and everything else give null.
export function pictureKindOf(file: { name: string; type: string }): BackgroundKind | null {
  return backgroundKind(file.type, file.name);
}

export type Picked = { kind: BackgroundKind; bytes: number; width: number; height: number };

export function sizeAdvice(kind: BrandKind, picked: Pick<Picked, "kind" | "width">) {
  return kind === "logo" ? logoSizeAdvice(picked.kind, picked.width) : backgroundSizeAdvice(picked.width);
}

// Can this picture be saved? The rights tick always is required; "small" needs the second tick. (Same wording as the store card.)
export function canSave(kind: BrandKind, picked: Picked, ticks: { rights: boolean; small: boolean }) {
  // The store's logo rules also accept SVG; a Business website does not (no safe cleaner yet), so anything but PNG, JPG and WebP stops here for both kinds.
  if (picked.kind !== "png" && picked.kind !== "jpeg" && picked.kind !== "webp") return { ok: false, reason: "Please choose a PNG, JPG or WebP picture. SVG pictures are not supported here yet." };
  // The store's rules judge the ORIGINAL file against 10 MB. Here the picture is shrunk before it is uploaded, so a big phone photo is fine: brandProblem allows originals up to 25 MB and
  // fitsBuilder demands that the SHRUNK result is at most 8 MB. Empty or unreadable sizes still stop here.
  const input = { kind: picked.kind, bytes: Math.min(picked.bytes, 10 * 1024 * 1024), width: picked.width, rightsConfirmed: ticks.rights, acknowledgedSmall: ticks.small };
  return kind === "logo" ? logoCanContinue(input) : backgroundCanContinue(input);
}

// The size to store at (never enlarged, longest side at most 2400 px) and the file type to store as. A logo keeps its type so a see-through PNG stays see-through;
// a big PNG background (almost always a photo) becomes a JPEG, which is far smaller. Quality steps are tried in order until the file fits the builder's limit.
export function fitPlan(kind: BrandKind, picked: Picked) {
  const size = kind === "logo" ? logoStoredSize(picked.width, picked.height) : backgroundStoredSize(picked.width, picked.height);
  const asJpeg = kind === "background" && (picked.kind === "jpeg" || (picked.kind === "png" && picked.bytes > 1_500_000));
  const type = asJpeg ? "image/jpeg" : picked.kind === "png" ? "image/png" : picked.kind === "webp" ? "image/webp" : "image/jpeg";
  const needsWork = Boolean(size?.resized) || picked.bytes > MAX_PUBLISH_BYTES || (asJpeg && picked.kind === "png");
  return { width: size?.width ?? picked.width, height: size?.height ?? picked.height, type, needsWork, qualities: type === "image/png" ? [1] : [0.92, 0.85, 0.75, 0.6] };
}

export const fitsBuilder = (bytes: number) => Number.isFinite(bytes) && bytes > 0 && bytes <= MAX_PUBLISH_BYTES;

// Friendly version of the database's refusals; the server's own sentence is never shown as it is.
export function brandErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (/active plan/i.test(message)) return "Your website pictures need an active plan.";
  if (/does not allow website pictures/i.test(message)) return "Pictures cannot be added to this account right now.";
  if (/JPG, PNG or WebP/i.test(message)) return "Only JPG, PNG or WebP pictures can be used on your website.";
  if (/smaller than 10 MB/i.test(message)) return "That picture is over 10 MB. Please choose a smaller one.";
  if (/already used somewhere else/i.test(message)) return "That picture is already used somewhere else on your website. Please choose a different file.";
  if (/Upload your background picture first/i.test(message)) return "Upload your background picture first, then choose it.";
  if (/not found in your files/i.test(message)) return "That picture could not be found in your files. Please try uploading it again.";
  if (/Choose none|Choose logo or background/i.test(message)) return "That choice is not available. Please pick one from the list.";
  return "That did not work. Nothing was changed; please try again.";
}

export function savedMessage(kind: BrandKind) {
  return kind === "logo"
    ? "Your logo is saved. It is being checked for safety, then it shows on your website the next time your site is updated."
    : "Your background is saved. It is being checked for safety, then it shows on your website the next time your site is updated.";
}
