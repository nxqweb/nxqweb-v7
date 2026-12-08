// Per-site heading wording (owner plan 2026-12-08). The multi-page template (templates/business-v2/app.js applyPageCopy) reads an optional siteConfig.pageCopy block.
// This file decides, deterministically and with NO AI call, what the plan carries: creator-type businesses (video, podcast, streaming, music, social) get wording that
// fits a creator; every other business gets nothing, so its site keeps the template's default words exactly as before. Pure functions, no network.
// Path: prepare-build-plan (plan.page_copy) -> build-business-website (site.config.js "pageCopy") -> the template. Keys must match applyPageCopy; a test fails on drift.

export const PAGE_COPY_KEYS = ["homeServicesHeading", "homeServicesIntro", "servicesHeading", "servicesIntro", "aboutHeading", "contactHeading", "contactIntro"];
export const MAX_HEADING = 80;
export const MAX_INTRO = 200;

const CREATOR = /\b(content creators?|creators?|youtubers?|youtube|podcast(?:ing|ers?|s)?|streamers?|streaming|twitch|influencers?|vlog(?:gers?|ging|s)?|tiktok|musicians?)\b/i;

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
