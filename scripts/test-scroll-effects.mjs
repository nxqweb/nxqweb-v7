// Offline test for the SCROLL EFFECTS choice (owner request 2026-12-08: gentle reveal as sections scroll into view).
// Chain: setup brief (src/lib/websiteBrief.ts) -> report line "Scroll effects: ..." -> Edge helper (supabase/functions/_shared/site-options.mjs, plan.site_options.scroll_effects)
// -> builder (design.scrollEffects in site.config.js) -> template (templates/business-v2 data-style). SCROLL_ROOT lets the control run test a broken throwaway copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const root = path.resolve(process.env.SCROLL_ROOT || ".");
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { briefOptionLines, briefOptionsFromReport, scrollEffectsOptions, normalizeScrollEffects, parseDraft, redesignDescription, defaultBriefOptions, safeReportText } = await load("src/lib/websiteBrief.ts");
const { siteOptionsFromReport, normalizeSiteOptions, SCROLL_EFFECTS } = await load("supabase/functions/_shared/site-options.mjs");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const app = read("templates/business-v2/app.js");
const css = read("templates/business-v2/styles.css");
const builder = read("supabase/functions/build-business-website/index.ts");
const edge = read("supabase/functions/_shared/site-options.mjs");
const portal = read("src/pages/ClientPortal.tsx");
const picker = read("src/components/ScrollEffectsPicker.tsx");
const values = scrollEffectsOptions.map((o) => o.value);
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };
const redesign = (options) => redesignDescription({ whatToChange: "New look please", styleDirection: "", pagesNeeded: "", extra: "", options });

// ---- brief -> report -> Edge helper
check("there are exactly two settings and the first is the look every site had before", values.join() === "off,gentle");
check("the Edge helper knows exactly the brief's settings", SCROLL_EFFECTS.join() === values.join());
check("every setting written by the brief is read back by the Edge helper and by the brief itself", scrollEffectsOptions.every((o) => { const r = readerFor(briefOptionLines({ ...defaultBriefOptions, scrollEffects: o.value })); return siteOptionsFromReport(r).scroll_effects === o.value && briefOptionsFromReport(r).scrollEffects === o.value; }));
check("the default writes no report line, so existing reports and sites do not change", !briefOptionLines({ ...defaultBriefOptions }).some((l) => l.startsWith("Scroll effects")));
check("a report with no line, or a junk one, means off", siteOptionsFromReport(() => "").scroll_effects === "off" && siteOptionsFromReport((l) => (l === "Scroll effects" ? "wobble" : "")).scroll_effects === "off");
check("plan data is untrusted: only the two settings pass through", normalizeSiteOptions({ scroll_effects: "gentle" }).scroll_effects === "gentle" && [null, "x", 5, { scroll_effects: "<script>" }, { scroll_effects: 3 }].every((v) => normalizeSiteOptions(v).scroll_effects === "off"));
check("free text cannot fake the line", safeReportText("Scroll effects: Gentle reveal").startsWith("- "));
check("drafts keep a good setting and drop a bad one", parseDraft(JSON.stringify({ scrollEffects: "gentle" })).scrollEffects === "gentle" && parseDraft(JSON.stringify({ scrollEffects: "wild" })).scrollEffects === "off");
check("the redesign text lists it only when it was changed", /Scroll effects/.test(redesign({ ...defaultBriefOptions, scrollEffects: "gentle" })) && !/Scroll effects/.test(redesign({ ...defaultBriefOptions })));
check("normalizeScrollEffects never throws and defaults", normalizeScrollEffects(undefined) === "off" && normalizeScrollEffects({}) === "off" && normalizeScrollEffects("gentle") === "gentle");

// ---- builder, Edge helper, template
check("the builder writes design.scrollEffects from the plan's site options", /scrollEffects:\s*siteOptions\.scroll_effects/.test(builder));
check("the Edge helper keeps scroll_effects in the defaults and in the report reader", /scroll_effects:\s*"off"/.test(edge) && /scroll_effects:\s*LABEL_TO_SCROLL_EFFECTS/.test(edge));
const keysLine = (app.match(/const SCROLL_EFFECT_KEYS = \[([^\]]*)\]/) || [])[1] || "";
check("the template accepts exactly the same two settings", keysLine.replace(/['\s]/g, "") === values.join());
check("the template falls back to off for anything else", /SCROLL_EFFECT_KEYS\.includes\(design\?\.scrollEffects\) \? design\.scrollEffects : 'off'/.test(app));
check("the reveal runs after render() so the script-made cards are included", /\nrender\(\);[\s\S]*dataset\.scroll === 'gentle'\) startScrollReveal\(\);/.test(app));
check("reduced motion, no IntersectionObserver or no targets means nothing is ever hidden", /if \(calm \|\| typeof IntersectionObserver !== 'function'\) return;/.test(app) && /matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/.test(app) && /if \(!targets\.length\) return;/.test(app));
check("content is hidden ONLY after the script has set data-reveal (no-script pages stay visible)", /html\[data-reveal="on"\] \.reveal \{[^}]*opacity: 0/.test(css) && !/(^|\n)\.reveal \{/.test(css) && /dataset\.reveal = 'on'/.test(app));
check("each block is revealed once and then no longer watched", /seen\.unobserve\(entry\.target\)/.test(app));
check("the CSS also forces everything visible under reduced motion", /@media \(prefers-reduced-motion: reduce\) \{ html\[data-reveal="on"\] \.reveal \{ opacity: 1; transform: none;/.test(css));

// ---- the setup form
check("the setup form shows the picker, keeps it in the draft and writes it into the report", /<ScrollEffectsPicker onChange=\{setScrollEffects\} value=\{scrollEffects\} \/>/.test(portal) && /siteStyle, scrollEffects, colourNotes,\n/.test(portal) && (portal.match(/logoSpot, siteStyle, scrollEffects \}\)/g) || []).length === 2 && /setScrollEffects\(savedOptions\.scrollEffects/.test(portal) && /draft\.scrollEffects\) setScrollEffects/.test(portal));
check("the picker has one radio tile per setting, no pictures loaded", /scrollEffectsOptions\.map/.test(picker) && /type="radio"/.test(picker) && /data-testid="scroll-effects"/.test(picker) && !/<img|src=/.test(picker));

check("a revealed link card still lifts on hover (the reveal rule must not freeze it)", /data-reveal="on"\] \.link-card\.reveal\.is-visible:hover[^{]*\{[^}]*translateY\(-2px\)/.test(read("templates/business-v2/styles.css")));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll scroll effects checks passed.");
