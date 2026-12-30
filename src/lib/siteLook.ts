// The look of a client's website for their store and booking page on the same address (lib/sitePlace.ts). The website's own saved options are used, never a second copy.
// What an older website never chose stays at the look its pages really have (clean letters, soft corners); nothing is mixed in here.
import { normalizeSiteOptions, resolveColourMode } from "../../supabase/functions/_shared/site-options.mjs";
import type { BookingLook } from "./bookingLook";
import type { SiteParts } from "./sitePlace";

// A website with a light and a dark version remembers the visitor's choice in this browser. Same address, so the same choice counts here (templates/business-v2/app.js).
function visitorMode(): "light" | "dark" {
  try {
    const saved = window.localStorage.getItem("nxq-site-mode");
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* private window */ }
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function siteLook(place: SiteParts): BookingLook {
  const options = normalizeSiteOptions(place.look);
  const theme = options.theme_key || "midnight_blue";
  const mode = resolveColourMode(options.color_mode, theme);
  const { design } = options;
  return {
    theme_key: theme, color_mode: mode === "both" ? visitorMode() : mode === "light" ? "light" : "dark", logo_spot: "header", logo_size: design.logo_size || "medium",
    opening: design.opening || "split", services: design.services || "cards", fonts: design.fonts || (options.site_style === "signature" ? "classic" : "crisp"), corners: design.corners || "soft",
    brand_color: design.brand_color, logo: "",
  };
}
