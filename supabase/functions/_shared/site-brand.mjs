// The client's LOGO and BACKGROUND on the Business website (plan: docs/BUSINESS_SITE_BRAND_PLAN.md): which pictures may be published, how they are named inside the site repo,
// and the two config fields the template understands (brand.logo and design.background). Pure functions: no network, no environment, no logging.
// The builder (build-business-website) downloads the files; the database function get_site_brand_for_build (draft migration 15) only ever returns pictures whose malware scan came back
// clean AND released and that the owner has not hidden. Every rule here is a second line of defence, tested offline in scripts/test-site-brand.mjs.
// The builder wiring is a parked patch (docs/drafts/patches/15_builder_brand.patch) until that migration is applied: nothing calls this file yet.
import { IMAGE_TYPES } from "./site-photos.mjs";

// A logo or background above this is skipped (and reported) instead of risking the worker's memory. The portal shrinks pictures before upload, so this is unusual.
export const MAX_BRAND_PUBLISH_BYTES = 8 * 1024 * 1024;
export const BACKGROUND_STYLES = Object.freeze(["aurora", "grid", "spotlight"]);
export const BACKGROUND_MODES = Object.freeze(["none", "image", ...BACKGROUND_STYLES]);
export const BRAND_ROLES = Object.freeze(["logo", "background"]);

const FILE_NAME = /^(logo|background)\.(?:jpg|png|webp)$/;

// Names inside the site repo are chosen by us, never by the client: logo.png, background.jpg ... (the template only loads exactly these).
export function brandFileName(role, mimeType) {
  const extension = IMAGE_TYPES[mimeType];
  if (!BRAND_ROLES.includes(role) || !extension) throw new Error("Unsupported brand picture.");
  return `${role}.${extension}`;
}

// payload: what get_site_brand_for_build returned ({ files: [...], settings: {...} }). Returns the one usable picture per role, why others were skipped, and the choices.
export function selectBrandFiles(payload) {
  const value = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const rows = Array.isArray(value.files) ? value.files : [];
  /** @type {Record<string, any>} */
  const selected = {};
  const skipped = [];
  for (const row of rows) {
    const role = row && typeof row.role === "string" ? row.role : "";
    if (!BRAND_ROLES.includes(role)) { skipped.push({ file_id: row?.file_id ?? null, reason: "not a logo or background" }); continue; }
    if (selected[role]) { skipped.push({ file_id: row.file_id, reason: `more than one ${role}` }); continue; }
    const type = typeof row.file_type === "string" ? row.file_type.toLowerCase() : "";
    if (!IMAGE_TYPES[type]) { skipped.push({ file_id: row.file_id, reason: "not a JPG, PNG or WebP" }); continue; }
    if (typeof row.storage_path !== "string" || !row.storage_path || row.bucket_id !== "client-files") { skipped.push({ file_id: row.file_id, reason: "not in the client files bucket" }); continue; }
    if (!(Number(row.file_size) > 0) || Number(row.file_size) > MAX_BRAND_PUBLISH_BYTES) { skipped.push({ file_id: row.file_id, reason: "larger than 8 MB" }); continue; }
    if (typeof row.content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.content_sha256.toLowerCase())) { skipped.push({ file_id: row.file_id, reason: "the safety check did not record a fingerprint" }); continue; }
    selected[role] = row;
  }
  const raw = value.settings && typeof value.settings === "object" && !Array.isArray(value.settings) ? value.settings : {};
  const settings = {
    logoShowName: raw.logo_show_name !== false,
    backgroundMode: typeof raw.background_mode === "string" && BACKGROUND_MODES.includes(raw.background_mode) ? raw.background_mode : "none",
  };
  return { selected, skipped, settings };
}

// published: { logo?: "logo.png", background?: "background.jpg" } (names the build really wrote). Returns the two template fields, either of which may be null.
// "my own picture" with no picture available (not scanned yet, hidden by the owner, unusable) quietly falls back to the normal look instead of breaking the build.
export function buildBrandConfig({ published, settings }) {
  const names = published && typeof published === "object" ? published : {};
  const choices = settings && typeof settings === "object" ? settings : {};
  const logo = typeof names.logo === "string" && FILE_NAME.test(names.logo) && names.logo.startsWith("logo.")
    ? { src: `./brand/${names.logo}`, showName: choices.logoShowName !== false }
    : null;
  let background = null;
  if (choices.backgroundMode === "image" && typeof names.background === "string" && FILE_NAME.test(names.background) && names.background.startsWith("background.")) {
    background = { type: "image", src: `./brand/${names.background}` };
  } else if (BACKGROUND_STYLES.includes(choices.backgroundMode)) {
    background = { type: "style", style: choices.backgroundMode };
  }
  return { logo, background };
}

// Adds the two fields to a generated site config WITHOUT changing anything else and without modifying the original. With nothing to add the config comes back as it was.
export function applyBrandConfig(config, brand) {
  const base = config && typeof config === "object" ? config : {};
  const logo = brand?.logo ?? null;
  const background = brand?.background ?? null;
  if (!logo && !background) return base;
  return {
    ...base,
    ...(logo ? { brand: { ...(base.brand || {}), logo } } : {}),
    ...(background ? { design: { ...(base.design || {}), background } } : {}),
  };
}

// Files this feature put in the client's repo (brand/logo.ext, brand/background.ext) that the current build did not write again: a removed picture, one the owner hid, one whose scan
// was later flagged, or a slot whose type changed (png -> jpg). They must be deleted, or an old, guessable address would keep serving a picture the client no longer wants public.
// Anything else in the folder is never touched.
export function staleBrandFiles(existingNames, keepNames) {
  const keep = new Set(Array.isArray(keepNames) ? keepNames : []);
  return (Array.isArray(existingNames) ? existingNames : []).filter((name) => typeof name === "string" && FILE_NAME.test(name) && !keep.has(name));
}

// The database function may not exist yet (migration not applied): that is "no brand pictures", not a failed build. A bare "undefined function" code is NOT treated this way,
// because it could be a bug inside the function once it exists, and that must fail the build instead of silently hiding the pictures.
export function isMissingBrandFunction(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "").toLowerCase();
  return code === "PGRST202" || (message.includes("get_site_brand_for_build") && (message.includes("does not exist") || message.includes("schema cache") || message.includes("could not find")));
}
