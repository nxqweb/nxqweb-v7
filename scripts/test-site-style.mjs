// Offline test for the website STYLE choice (owner request 2026-12-07: "Clean and modern" vs "Elegant and centered" signature look).
// Chain: setup brief (src/lib/websiteBrief.ts) -> report line "Website style: ..." -> Edge helper (supabase/functions/_shared/site-options.mjs, plan.site_options.site_style)
// -> builder (design.styleKey in site.config.js) -> template (templates/business-v2 data-style). STYLE_ROOT lets the control run test a broken throwaway copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const root = path.resolve(process.env.STYLE_ROOT || ".");
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { briefOptionLines, briefOptionsFromReport, siteStyleOptions, normalizeSiteStyle, parseDraft, redesignDescription, defaultBriefOptions, safeReportText } = await load("src/lib/websiteBrief.ts");
const { siteOptionsFromReport, normalizeSiteOptions, SITE_STYLES } = await load("supabase/functions/_shared/site-options.mjs");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const app = read("templates/business-v2/app.js");
const builder = read("supabase/functions/build-business-website/index.ts");
const edge = read("supabase/functions/_shared/site-options.mjs");
const portal = read("src/pages/ClientPortal.tsx");
const picker = read("src/components/SiteStylePicker.tsx");
const values = siteStyleOptions.map((o) => o.value);
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };
const redesign = (options) => redesignDescription({ whatToChange: "New look please", styleDirection: "", pagesNeeded: "", extra: "", options });

// ---- brief -> report -> Edge helper
check("there are exactly two styles and the first is the look every site had before", values.join() === "modern,signature");
check("the Edge helper knows exactly the brief's styles", SITE_STYLES.join() === values.join());
check("every style written by the brief is read back by the Edge helper and by the brief itself", siteStyleOptions.every((o) => { const r = readerFor(briefOptionLines({ ...defaultBriefOptions, siteStyle: o.value })); return siteOptionsFromReport(r).site_style === o.value && briefOptionsFromReport(r).siteStyle === o.value; }));
check("the default style writes no report line, so existing reports and sites do not change", !briefOptionLines({ ...defaultBriefOptions }).some((l) => l.startsWith("Website style")) && !briefOptionLines({ ...defaultBriefOptions, siteStyle: "modern" }).some((l) => l.startsWith("Website style")));
check("a report with no style line, or a junk one, means the default", siteOptionsFromReport(() => "").site_style === "modern" && siteOptionsFromReport((l) => (l === "Website style" ? "wild west" : "")).site_style === "modern");
check("plan data is untrusted: only the two styles pass through", normalizeSiteOptions({ site_style: "signature" }).site_style === "signature" && [null, "x", 5, { site_style: "<script>" }, { site_style: 3 }].every((v) => normalizeSiteOptions(v).site_style === "modern"));
check("free text cannot fake the style line", safeReportText("Website style: Elegant and centered").startsWith("- "));
check("drafts keep a good style and drop a bad one", parseDraft(JSON.stringify({ siteStyle: "signature" })).siteStyle === "signature" && parseDraft(JSON.stringify({ siteStyle: "neon" })).siteStyle === "modern");
check("the redesign text lists the style only when it was changed", /Website style/.test(redesign({ ...defaultBriefOptions, siteStyle: "signature" })) && !/Website style/.test(redesign({ ...defaultBriefOptions })));
check("normalizeSiteStyle never throws and defaults", normalizeSiteStyle(undefined) === "modern" && normalizeSiteStyle({}) === "modern" && normalizeSiteStyle("signature") === "signature");

// ---- builder, Edge helper, template
check("the builder writes design.styleKey from the plan's site options", /styleKey:\s*siteOptions\.site_style/.test(builder));
check("the Edge helper keeps site_style in the defaults and in the report reader", /site_style:\s*"modern"/.test(edge) && /site_style:\s*LABEL_TO_SITE_STYLE/.test(edge));
const keysLine = (app.match(/const STYLE_KEYS = \[([^\]]*)\]/) || [])[1] || "";
check("the template accepts exactly the same two styles", keysLine.replace(/['\s]/g, "") === values.join());
check("the template falls back to modern for anything else and reads design.styleKey", /STYLE_KEYS\.includes\(design\?\.styleKey\) \? design\.styleKey : 'modern'/.test(app));

// ---- the setup form
check("the setup form shows the picker, keeps it in the draft and writes it into the report", /<SiteStylePicker onChange=\{setSiteStyle\} value=\{siteStyle\} \/>/.test(portal) && /logoSpot, siteStyle, scrollEffects, colourNotes,\n/.test(portal) && (portal.match(/colourNotes, logoSpot, siteStyle, scrollEffects \}\)/g) || []).length === 2 && /setSiteStyle\(savedOptions\.siteStyle/.test(portal) && /setSiteStyle\(draft\.siteStyle\)|draft\.siteStyle\) setSiteStyle/.test(portal));
check("the picker has one radio tile per style and a drawn example, no pictures loaded", /siteStyleOptions\.map/.test(picker) && /type="radio"/.test(picker) && /data-testid="site-style"/.test(picker) && !/<img|src=/.test(picker));

check("the portal is honest that style and scroll choices only show on the newer template", /id="site-options-note"/.test(portal) && /newer multi-page template/.test(portal) && portal.indexOf("<ScrollEffectsPicker") < portal.indexOf("site-options-note"));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll website style checks passed.");
