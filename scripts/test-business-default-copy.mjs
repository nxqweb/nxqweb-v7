// Offline test: the default and industry-preset website copy makes no claim the grounding validator rejects, for any kind of business.
import fs from "node:fs";
import * as copy from "../supabase/functions/_shared/business-default-copy.ts";
import { getBusinessIndustryPreset, getPresetServiceDescription } from "../supabase/functions/_shared/business-industry-presets.ts";
import { findUnsupportedMarketingClaims } from "../supabase/functions/_shared/ai-grounding.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const businesses = [
  { name: "Acme Plumbing", type: "plumbing", area: "Butte County", services: ["Drain cleaning", "Water heater repair"] },
  { name: "Sunrise Dental", type: "dental practice", area: "", services: ["Cleanings", "Whitening"] },
  { name: "Bella Salon", type: "hair salon", area: "Downtown Austin", services: ["Cuts", "Color"] },
  { name: "Local Business", type: "local service business", area: "", services: [] },
  { name: "Green Roots", type: "tree service", area: "Chico", services: ["Tree removal", "Stump grinding", "Storm cleanup", "Emergency cleanup"] },
];

for (const b of businesses) {
  const strategy = {
    positioning: copy.defaultAboutBody(b.name, b.type),
    value_proposition: copy.defaultSubheadline(b.type),
    hero: { eyebrow: copy.defaultEyebrow(b.area), headline: copy.defaultHeadline(b.name), subheadline: copy.defaultSubheadline(b.type) },
    service_descriptions: (b.services.length ? b.services : [copy.defaultFallbackServiceTitle]).map((service) => ({ service, description: copy.defaultServiceDescription(service, b.type) })),
    trust_points: [copy.defaultTrustHeading, ...copy.defaultTrustPoints(b.area)],
    about_summary: copy.defaultAboutBody(b.name, b.type),
  };
  const input = { business_name: b.name, business_type: b.type, service_area: b.area, services: b.services, goals: "" };
  check(`default copy makes no unsupported claims (${b.name})`, findUnsupportedMarketingClaims(strategy, input).length === 0, findUnsupportedMarketingClaims(strategy, input).join(", "));
  check(`default about heading is a plain label (${b.name})`, copy.defaultAboutHeading(b.name) === `About ${b.name}`);

  const preset = getBusinessIndustryPreset(b.type);
  if (preset) {
    const presetStrategy = {
      positioning: preset.aboutBody(b.name, b.area), value_proposition: preset.heroSubheadline,
      hero: { eyebrow: preset.heroEyebrow(b.area), headline: preset.heroHeadline(b.name), subheadline: preset.heroSubheadline },
      service_descriptions: b.services.map((service) => ({ service, description: getPresetServiceDescription(preset, service) })),
      trust_points: [preset.trustHeading, ...preset.trustPoints], about_summary: preset.aboutBody(b.name, b.area),
    };
    check(`industry preset copy makes no unsupported claims (${b.name})`, findUnsupportedMarketingClaims(presetStrategy, input).length === 0, findUnsupportedMarketingClaims(presetStrategy, input).join(", "));
    const noArea = { ...presetStrategy, hero: { ...presetStrategy.hero, eyebrow: preset.heroEyebrow("") } };
    check(`industry preset copy without a service area makes no claims (${b.name})`, findUnsupportedMarketingClaims(noArea, { ...input, service_area: "" }).length === 0);
  }
}

// ---- the trade presets added 2026-12-03 ----
const trades = [
  { type: "plumbing", key: "plumbing_services_v1", name: "Pipe Co", area: "Butte County", services: ["Leak repair", "Drain cleaning", "Water heater", "Fixture installation"] },
  { type: "HVAC and heating", key: "hvac_services_v1", name: "Comfort Co", area: "", services: ["AC repair", "Furnace", "Maintenance", "Installation"] },
  { type: "electrician", key: "electrical_services_v1", name: "Volt Co", area: "Chico", services: ["Lighting", "Panel upgrade", "EV charger", "Wiring"] },
  { type: "house cleaning", key: "cleaning_services_v1", name: "Tidy Co", area: "Downtown", services: ["House cleaning", "Deep cleaning", "Office cleaning", "Window cleaning"] },
  { type: "lawn care and landscaping", key: "landscaping_services_v1", name: "Green Co", area: "", services: ["Lawn care", "Irrigation", "Hardscape", "Garden design"] },
  { type: "roofing contractor", key: "roofing_services_v1", name: "Top Co", area: "Orland", services: ["Roof repair", "Roof inspection", "Storm damage", "Gutters"] },
];
for (const b of trades) {
  const preset = getBusinessIndustryPreset(b.type);
  check(`a '${b.type}' business gets the ${b.key} preset`, preset?.key === b.key, preset?.key);
  if (!preset) continue;
  const input = { business_name: b.name, business_type: b.type, service_area: b.area, services: b.services, goals: "" };
  const strategy = {
    positioning: preset.aboutBody(b.name, b.area), value_proposition: preset.heroSubheadline,
    hero: { eyebrow: preset.heroEyebrow(b.area), headline: preset.heroHeadline(b.name), subheadline: preset.heroSubheadline },
    service_descriptions: b.services.map((service) => ({ service, description: getPresetServiceDescription(preset, service) })),
    trust_points: [preset.trustHeading, ...preset.trustPoints], about_summary: preset.aboutBody(b.name, b.area),
  };
  const everything = JSON.stringify([strategy, preset.primaryCta, preset.secondaryCta]);
  check(`${b.key}: no unsupported marketing claim (licence, speed, price, guarantee, awards...)`, findUnsupportedMarketingClaims(strategy, input).length === 0, findUnsupportedMarketingClaims(strategy, input).join(", "));
  check(`${b.key}: no superlative, price, rating or credential words (the shared validator misses forms such as "fastest"; finding F14)`, !/\b(fastest|quickest|cheapest|lowest|number one|#1|top[- ]rated|five[- ]star|affordable|free|insured|bonded|certified|accredited|award|awarded|years?|experienced|experts?|trusted|reliable|premium|guaranteed?)\b/i.test(everything), everything.match(/\b(fastest|quickest|cheapest|lowest|affordable|free|insured|bonded|certified|award\w*|years?|experienced|experts?|trusted|reliable|premium|guaranteed?)\b/i)?.[0]);
  check(`${b.key}: every service of the business gets its own description`, strategy.service_descriptions.every((s) => s.description.length > 40), strategy.service_descriptions.filter((s) => s.description.length <= 40).map((s) => s.service).join(","));
  check(`${b.key}: no leftover placeholder or other trade's words`, !/NXQX|lorem|tree|undefined|\[object/i.test(everything), everything.match(/NXQX|lorem|tree|undefined/i)?.[0]);
  check(`${b.key}: works without a service area and the headline names the business`, !/undefined|serving $/.test(preset.heroEyebrow("")) && preset.heroHeadline(b.name).startsWith(b.name));
}
check("an unrelated business (dental, salon, a generic local business) still gets NO preset", ["dental practice", "hair salon", "local service business", "restaurant", ""].every((type) => getBusinessIndustryPreset(type) === null));
check("tree care keeps winning over the new trades (hand-written copy is not replaced)", getBusinessIndustryPreset("tree service and landscaping")?.key === "tree_services_v1" && getBusinessIndustryPreset("roofing and tree removal")?.key === "tree_services_v1");
check("the preset keys are all different", new Set(["tree service", ...trades.map((x) => x.type)].map((type) => getBusinessIndustryPreset(type)?.key)).size === trades.length + 1);

const build = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
check("website builder uses the shared default copy", build.includes('import * as defaultCopy from "../_shared/business-default-copy.ts"') && build.includes("defaultCopy.defaultHeadline(businessName)"));
check("website builder no longer ships 'Trusted local service' / 'Professional service. Clear results.' defaults", !build.includes("Trusted local service") && !build.includes("Professional service. Clear results.") && !build.includes("Built around trust and reliable service"));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll business default-copy checks passed (offline).");
process.exit(failures ? 1 : 0);
