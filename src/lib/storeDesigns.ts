// One-of-a-kind store designs. A design is made for ONE shop (owner rule 2026-12-24: no two client sites look the same), so this is a short list and not a menu of themes.
// The colors, logo and texts still come from the shop's own look (storeBranding.ts); a design only changes how the page is staged. A shop that is not listed keeps the normal page.
//   bubbles: every product floats in a glass soap bubble over a warm golden-hour sky, and the candle in the logo burns (src/components/store/bubbles).
export type StoreDesign = "bubbles";
const designs: readonly StoreDesign[] = ["bubbles"];
// No shop uses one right now: the shop "bubbles" was made for went back to the normal page (owner, 2026-12-26). A design only shows when a look in the database names it, and that needs draft 58.

export function storeDesignFor(lookRow: unknown): StoreDesign | null {
  const look = lookRow && typeof lookRow === "object" && !Array.isArray(lookRow) ? (lookRow as Record<string, unknown>) : {};
  return designs.find((design) => design === look.design) ?? null;
}
