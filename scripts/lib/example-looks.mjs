// The looks of the newer example sites: the same choices a client makes in the setup form. What is left out is mixed from the name and the kind of business, exactly as for a client (finishDesign).
import { finishDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { normalizeSiteOptions } from "../../supabase/functions/_shared/site-options.mjs";

const looks = {
  "corvane-builders": { logo_spot: "header", design: { scene: "blueprint", opening: "split", services: "cards", fonts: "strong", corners: "sharp" } },
  "tarrowby-freight": { color_mode: "light", logo_spot: "header", design: { brand_color: "#0f766e", opening: "type", services: "list", fonts: "sharp", corners: "sharp", sections: ["services", "trust", "about", "reviews", "links"] } },
  "quillmere-law": { color_mode: "light", logo_spot: "bar_center", design: { brand_color: "#7a2e3a", opening: "centered", services: "list", fonts: "classic", corners: "sharp", sections: ["about", "services", "trust", "reviews", "links"] } },
  "larkmoor-hotels": { color_mode: "light", logo_spot: "centered", site_style: "signature", scroll_effects: "gentle", design: { brand_color: "#2f5d62", opening: "centered", services: "cards", fonts: "crafted", corners: "soft", logo_size: "medium", sections: ["trust", "about", "services", "reviews", "links"] } },
  "bluestep-pools": { logo_spot: "header", design: { scene: "pool", fonts: "friendly", corners: "round" } },
  "emberwick-barbecue": { logo_spot: "header", design: { scene: "coals", fonts: "strong", corners: "sharp", services: "list" } },
  "vellumere-nails": { logo_spot: "header", site_style: "signature", design: { scene: "silk", fonts: "classic", corners: "soft" } },
  "sudsworth-pet-grooming": { logo_spot: "header", design: { scene: "bubbles", fonts: "friendly", corners: "round", services: "cards" } },
  "glosswell-detailing": { logo_spot: "header", design: { scene: "carpaint", fonts: "sharp", corners: "soft" } },
  "nightwick-barbers": { logo_spot: "header", design: { scene: "neon", fonts: "strong", corners: "sharp", services: "list" } },
};
// site: { slug, name, type, theme }. null for the older examples, which keep the plain look of their theme.
export function exampleLook(site) {
  const look = looks[site.slug];
  if (!look) return null;
  return normalizeSiteOptions(finishDesign({ ...normalizeSiteOptions({ ...look, theme_key: site.theme, seo: false }), mixer: true }, { businessName: site.name, businessType: site.type }));
}
