// The look of a client's public booking page: the same building blocks as the website's design mixer (supabase/functions/_shared/design-mixer.mjs), so a booking page and a website with the same
// choices match. No look saved = the page exactly as it always was. Pure code: the database calls wait in
// docs/drafts/patches/46_booking_page_look.patch until draft 46 (docs/drafts/migrations/46_booking_page_look.sql) is a real migration. Until then no page has a look and the owner sees no card for it.
import type { CSSProperties } from "react";
import { brandPalette, DESIGN_FIELDS, EMPTY_DESIGN, finishDesign, LOGO_SPOTS, normalizeDesign, type SiteDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { DEFAULT_SITE_OPTIONS, normalizeSiteOptions, resolveColourMode, SITE_THEME_KEYS } from "../../supabase/functions/_shared/site-options.mjs";

export type BookingLook = {
  theme_key: string; color_mode: "light" | "dark"; logo_spot: string; logo_size: string; opening: string; services: string; fonts: string; corners: string;
  brand_color: string; // "#rrggbb" or "" (the color theme is used)
  logo: string; // a small picture as text (data:image/...), or ""
};
export type OwnerBookingLook = { look: BookingLook | null; website: BookingLook | null };
export type BookingLookApi = { load: () => Promise<OwnerBookingLook>; save: (look: BookingLook | null) => Promise<BookingLook | null> };
export type BookingLookReader = (slug: string) => Promise<BookingLook | null>;

export const LOGO_TEXT_MAX = 90_000; // about 65 KB of picture: sharp at the sizes used here, and small enough to load with the page
const LOGO_TEXT = /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
export const safeLogo = (value: unknown) => (typeof value === "string" && value.length <= LOGO_TEXT_MAX && LOGO_TEXT.test(value) ? value : "");

export const plainRecord = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const allowed = (field: "logo_size" | "opening" | "services" | "fonts" | "corners", value: unknown) => DESIGN_FIELDS[field].options.some((option) => option.value === value);

// Whatever comes back from the database is checked again here: anything unknown or missing means "no look", never a half-dressed page.
export function normalizeBookingLook(raw: unknown): BookingLook | null {
  const r = plainRecord(raw);
  const text = (key: string) => (typeof r[key] === "string" ? (r[key] as string) : "");
  if (!SITE_THEME_KEYS.includes(text("theme_key")) || (r.color_mode !== "light" && r.color_mode !== "dark") || !LOGO_SPOTS.includes(text("logo_spot"))) return null;
  for (const field of ["logo_size", "opening", "services", "fonts", "corners"] as const) if (!allowed(field, r[field])) return null;
  return {
    theme_key: text("theme_key"), color_mode: r.color_mode, logo_spot: text("logo_spot"), logo_size: text("logo_size"), opening: text("opening"), services: text("services"), fonts: text("fonts"), corners: text("corners"),
    brand_color: normalizeDesign({ brand_color: text("brand_color") }).brand_color, logo: safeLogo(r.logo),
  };
}

// What the owner is choosing on screen. "" or "mix" means "mix it for me"; finishLook fills those in with the website's own rule, so the preview already shows what will be saved.
export type LookDraft = { theme_key: string; color_mode: "light" | "dark"; logo_spot: string; design: SiteDesign; logo: string };
export const newDraft = (): LookDraft => ({ theme_key: "warm_earth", color_mode: "light", logo_spot: "mix", design: { ...EMPTY_DESIGN, sections: [] }, logo: "" });
export const draftFromLook = (look: BookingLook): LookDraft => ({
  theme_key: look.theme_key, color_mode: look.color_mode, logo_spot: look.logo_spot, logo: look.logo,
  design: { ...EMPTY_DESIGN, sections: [], logo_size: look.logo_size, opening: look.opening, services: look.services, fonts: look.fonts, corners: look.corners, brand_color: look.brand_color } as SiteDesign,
});
export function finishLook(draft: LookDraft, businessName: string): BookingLook {
  const options = { ...DEFAULT_SITE_OPTIONS, theme_key: draft.theme_key, color_mode: draft.color_mode, logo_spot: draft.logo_spot, design: draft.design, mixer: true };
  const done = finishDesign(options, { businessName });
  const { logo_size, opening, services, fonts, corners, brand_color } = done.design;
  return { theme_key: draft.theme_key, color_mode: draft.color_mode, logo_spot: done.logo_spot, logo_size, opening, services, fonts, corners, brand_color, logo: safeLogo(draft.logo) };
}

// "Match my website": the look saved in the client's website plan. A website from before the mixer has colors but no mix, so the rest is mixed from the business name.
export function lookFromWebsite(siteOptions: unknown, businessName: string): BookingLook | null {
  if (!siteOptions || typeof siteOptions !== "object") return null;
  const options = normalizeSiteOptions(siteOptions);
  if (!options.theme_key && !options.design.brand_color) return null;
  const theme = options.theme_key || "midnight_blue";
  const mode = resolveColourMode(options.color_mode, theme) === "dark" ? "dark" : "light";
  return finishLook({ theme_key: theme, color_mode: mode, logo_spot: options.logo_spot, design: { ...options.design, sections: [] }, logo: "" }, businessName);
}

export function lookAttributes(look: BookingLook) {
  return { "data-theme": look.theme_key, "data-mode": look.color_mode, "data-opening": look.opening, "data-services": look.services, "data-fonts": look.fonts, "data-corners": look.corners, "data-logo-spot": look.logo ? look.logo_spot : undefined, "data-logo-size": look.logo_size };
}
export function lookStyle(look: BookingLook): CSSProperties | undefined {
  const palette = brandPalette(look.brand_color);
  return palette ? (palette[look.color_mode] as CSSProperties) : undefined;
}

export function friendlyLookError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/Set up booking first/i.test(t)) return "Set up booking first.";
  if (/picture is too big/i.test(t)) return "That logo is too big to save. Try a simpler picture.";
  if (/not available for your account/i.test(t)) return "Booking is not available for your account right now. Please contact us.";
  return "Your look could not be saved right now. Nothing was changed. Please try again in a moment.";
}
