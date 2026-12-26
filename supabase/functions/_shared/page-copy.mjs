// Per-site heading wording (owner plan 2026-12-08). The multi-page template (templates/business-v2/app.js applyPageCopy) reads an optional siteConfig.pageCopy block.
// This file decides, deterministically and with NO AI call, what the plan carries: creator-type businesses (video, podcast, streaming, music, social) get wording that
// fits a creator; every other business gets nothing, so its site keeps the template's default words exactly as before. Pure functions, no network.
// Path: prepare-build-plan (plan.page_copy) -> build-business-website (site.config.js "pageCopy") -> the template. Keys must match applyPageCopy; a test fails on drift.

export const PAGE_COPY_KEYS = ["homeServicesHeading", "homeServicesIntro", "servicesHeading", "servicesIntro", "aboutHeading", "contactHeading", "contactIntro"];
export const MAX_HEADING = 80;
export const MAX_INTRO = 200;

const CREATOR = /\b(content creators?|creators?|youtubers?|podcast(?:ing|ers?|s)?|streamers?|twitch|influencers?|vlog(?:gers?|ging|s)?|tiktok|musicians?)\b/i;

export const CREATOR_PAGE_COPY = Object.freeze({
  homeServicesHeading: "What we make",
  homeServicesIntro: "A few highlights. The Services page has the full list.",
  servicesHeading: "What we make",
  servicesIntro: "Pick what you are here for, then get in touch.",
  aboutHeading: "Who we are",
  contactHeading: "Say hello",
  contactIntro: "Use the options below to reach out about collaborations, bookings or anything else.",
});

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const UNSAFE = /[<>]|(?:https?:\/\/|www\.|javascript:|data:|mailto:|tel:)/i;
const clean = (value, limit) => String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, limit);

// Which wording this business gets. Looks only at the business type and industry the client typed; anything unclear means no wording (the default words stay).
export function pageCopyFor({ businessType, industry } = {}) {
  const text = `${clean(businessType, 200)} ${clean(industry, 200)}`;
  return CREATOR.test(text) ? { ...CREATOR_PAGE_COPY } : {};
}

// Anything stored in a build plan is untrusted until it is normalized here: only the named keys, plain text, capped, no markup or addresses.
export function normalizePageCopy(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out = {};
  for (const key of PAGE_COPY_KEYS) {
    if (typeof value[key] !== "string") continue;
    const limit = key.endsWith("Intro") ? MAX_INTRO : MAX_HEADING;
    const text = clean(value[key], limit);
    if (text && !UNSAFE.test(text)) out[key] = text;
  }
  return out;
}

// What the builder spreads into site.config.js: nothing at all when there is no wording (the template then keeps every default word).
export function pageCopyConfigExtra(value) {
  const copy = normalizePageCopy(value);
  return Object.keys(copy).length ? { pageCopy: copy } : {};
}

// Which saved-page element gets which wording. Same mapping as applyPageCopy in templates/business-v2/app.js (a test pins both).
export const PAGE_COPY_SLOTS = Object.freeze({
  home: [["services-teaser-heading", "homeServicesHeading"], ["services-teaser-intro", "homeServicesIntro"]],
  services: [["page-heading", "servicesHeading"], ["page-intro", "servicesIntro"]],
  about: [["page-heading", "aboutHeading"]],
  contact: [["page-heading", "contactHeading"], ["page-intro", "contactIntro"]],
});
const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Writes the wording into the saved page itself, so there is no flash of the default words before the script runs. Each element must exist EXACTLY ONCE with plain text inside;
// otherwise that part is skipped and reported (the script still applies it in the browser). Same html comes back when there is no wording.
export function applyPageCopyToHtml(html, pageId, pageCopy) {
  const copy = normalizePageCopy(pageCopy);
  const applied = [];
  const skipped = [];
  let out = String(html);
  for (const [id, key] of PAGE_COPY_SLOTS[pageId] ?? []) {
    if (!copy[key]) continue;
    const pattern = new RegExp(`(<(h[1-6]|p)\\s+id="${id}"[^>]*>)([^<]*)(</\\2>)`, "g");
    const matches = out.match(pattern) ?? [];
    if (matches.length !== 1 || out.split(`id="${id}"`).length !== 2) { skipped.push(id); continue; }
    out = out.replace(pattern, (_all, open, _tag, _old, close) => `${open}${escapeHtml(copy[key])}${close}`);
    applied.push(id);
  }
  return { html: out, applied, skipped };
}

// Same as applyPageCopyToHtml for the base64 form the builder moves templates around in. The same base64 comes back when nothing changed.
export function applyPageCopyToBase64(base64, pageId, pageCopy) {
  const original = new TextDecoder().decode(Uint8Array.from(atob(String(base64).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  const result = applyPageCopyToHtml(original, pageId, pageCopy);
  if (result.html === original) return { base64, applied: result.applied, skipped: result.skipped };
  const bytes = new TextEncoder().encode(result.html);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { base64: btoa(binary), applied: result.applied, skipped: result.skipped };
}
