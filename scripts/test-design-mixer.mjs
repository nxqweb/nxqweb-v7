// The design mixer (owner decision 2026-12-21), offline: one shared list of building blocks (supabase/functions/_shared/design-mixer.mjs) used by the setup form, the live preview,
// the planner, the builder and, by name, the template. Checks the lists cannot drift, what a client skips is mixed the same way every time, an own brand color always stays readable,
// and a site from before the mixer does not change. Planted-bug controls included. The real-browser half is scripts/manual/setup-wizard-e2e.mjs.
import fs from "node:fs";
import * as mixer from "../supabase/functions/_shared/design-mixer.mjs";
import { applyStaticOptions, DEFAULT_SITE_OPTIONS, normalizeSiteOptions, resolveColourMode, siteOptionsFromReport } from "../supabase/functions/_shared/site-options.mjs";
import { briefOptionLines, defaultBriefOptions, parseDraft, RESERVED_REPORT_LABELS, safeReportText } from "../src/lib/websiteBrief.ts";

const { applyDesign, applyDesignToBase64, brandPalette, brandPaletteCss, DEFAULT_SECTIONS, DESIGN_FIELDS, designConfig, designFromReport, designReportLines, DESIGN_REPORT_LABELS, EMPTY_DESIGN, finishDesign, FONT_FILES, fontFilesFor, LOGO_SPOTS, normalizeBrandColor, normalizeDesign, normalizeSections, orderSections } = mixer;
let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const dir = "templates/business-v2";
const app = read(`${dir}/app.js`); const css = read(`${dir}/design.css`); const base = read(`${dir}/styles.css`); const home = read(`${dir}/index.html`);
const fields = Object.keys(DESIGN_FIELDS);
const valuesOf = (field) => DESIGN_FIELDS[field].options.map((o) => o.value);
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };

// ---- the template knows every name, and no other
const camel = { logo_size: "logoSize", opening: "opening", services: "services", fonts: "fonts", corners: "corners" };
const attribute = { logo_size: "logo-size", opening: "opening", services: "services", fonts: "fonts", corners: "corners" };
const templateList = (source, field) => (new RegExp(`\\n  ${camel[field]}: \\[([^\\]]*)\\],`).exec(source)?.[1] ?? "").replace(/['\s]/g, "").split(",");
const listsMatch = (source) => fields.every((f) => same(templateList(source, f), valuesOf(f))) && same((/const LOGO_SPOTS = \[([^\]]*)\]/.exec(source)?.[1] ?? "").replace(/['\s]/g, "").split(","), [...LOGO_SPOTS]);
check("the template's script accepts exactly the shared names, for every building block", listsMatch(app));
check("control: a font pair the template forgot is noticed", !listsMatch(app.replace("'crafted', 'sharp'],", "'crafted'],")));
const unstyled = (sheet) => fields.flatMap((f) => valuesOf(f).filter((v) => !sheet.includes(`data-${attribute[f]}="${v}"`)).map((v) => `${f}:${v}`));
check("every choice has its own rules in design.css ('cards' is the look the page already has)", same(unstyled(css), ["services:cards"]), unstyled(css).join());
check("control: an opening without rules is noticed", unstyled(css.replaceAll('data-opening="type"', 'data-opening="typo"')).includes("opening:type"));
const noMixRules = (sheet) => { const rules = sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@font-face \{[^}]*\}/g, "").replace(/@media [^{]+\{/g, "").split("}").map((r) => r.split("{")[0].trim()).filter(Boolean); return rules.filter((s) => !/data-(opening|services|fonts|corners|logo-size|bar)\b/.test(s) && !/footer-logo-plate|logo-badge/.test(s)); };
check("every rule in design.css needs a name from the mixer, so a site without a mix looks exactly as before", noMixRules(css).length === 0, noMixRules(css).join(" | "));
check("control: a rule that would change every site is noticed", noMixRules(`${css}\n.service-card { color: red; }`).length === 1);
const fixedColors = (sheet) => (sheet.replace(/\/\*[\s\S]*?\*\//g, "").match(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d/gi) ?? []);
check("design.css uses the theme's own colors; the only fixed ones are the plates that keep a dark or light logo visible", fixedColors(css).length === 4 && css.split("\n").filter((l) => fixedColors(l).length).every((l) => l.includes("[data-tone=")));
check("the page's stylesheet loads after the base styles on all four pages, and the two extra logo places ship hidden", ["index", "services", "about", "contact"].every((p) => { const h = read(`${dir}/${p}.html`); return h.indexOf("./styles.css") > 0 && h.indexOf("./design.css") > h.indexOf("./styles.css") && /id="footer-logo-plate"[^>]*\shidden>/.test(h) && /id="logo-badge"[^>]*\shidden>/.test(h); }));
check("size budget: design.css under 18 KB", Buffer.byteLength(css) < 18000, String(Buffer.byteLength(css)));
check("the two cards in the opening stand one above the other in both templates, so they can never cover each other's words", ["templates/business-v1", dir].every((d) => { const s = read(`${d}/styles.css`); return /\n\.visual-card \{ position: relative;/.test(s) && !/\.visual-card[a-z-]* \{[^}]*position: absolute/.test(s); }));

// ---- fonts
const fontFiles = fs.readdirSync(`${dir}/fonts`).filter((f) => f.endsWith(".woff2")).sort();
check("every font file is used by a pair, every pair's files exist and are real woff2 files, and each has a rule", same(fontFiles, [...new Set(Object.values(FONT_FILES).flat())].sort()) && same(Object.keys(FONT_FILES).sort(), valuesOf("fonts").sort()) && fontFiles.every((f) => fs.readFileSync(`${dir}/fonts/${f}`).subarray(0, 4).toString() === "wOF2" && css.includes(`url("./fonts/${f}")`)) && (css.match(/@font-face/g) ?? []).length === fontFiles.length);
check("a visitor downloads at most two small font files, from the client's own site", Object.values(FONT_FILES).every((files) => files.length <= 2 && files.reduce((sum, f) => sum + fs.statSync(`${dir}/fonts/${f}`).size, 0) < 90000) && !/https?:/.test(css) && (css.match(/font-display: swap/g) ?? []).length === fontFiles.length);
check("the license travels with the fonts, and a site without a pair gets no font files", fs.existsSync(`${dir}/fonts/OFL.txt`) && /SIL OPEN FONT LICENSE/i.test(read(`${dir}/fonts/OFL.txt`)) && same(fontFilesFor({ fonts: "classic" }), ["fonts/playfair-display.woff2", "fonts/source-sans-3.woff2", "fonts/OFL.txt"]) && same(fontFilesFor(EMPTY_DESIGN), []) && same(fontFilesFor({ fonts: "../../x" }), []));

// ---- setup form -> signed report -> planner
const every = fields.flatMap((f) => valuesOf(f).map((v) => ({ ...EMPTY_DESIGN, [f]: v })));
const full = { logo_size: "large", opening: "block", services: "tiles", fonts: "crafted", corners: "round", sections: ["reviews", "about", "services", "links", "trust"], brand_color: "#1f7a4d" };
const roundTrips = [...every, full, { ...EMPTY_DESIGN, sections: full.sections }, { ...EMPTY_DESIGN, brand_color: "#abcdef" }, EMPTY_DESIGN];
check("every choice is written into the report and read back the same", roundTrips.every((d) => same(designFromReport(readerFor(designReportLines(d))), normalizeDesign(d))));
check("the report says which brief came from the mixer form, in reserved words free text cannot fake", designReportLines(EMPTY_DESIGN).length === 1 && DESIGN_REPORT_LABELS.every((l) => RESERVED_REPORT_LABELS.includes(l) && safeReportText(`${l}: Large`).startsWith("- ")) && designReportLines(full).every((l) => DESIGN_REPORT_LABELS.includes(l.slice(0, l.indexOf(":")))));
check("choices keep in the draft and junk is dropped", same(parseDraft(JSON.stringify({ design: full })).design, full) && same(parseDraft(JSON.stringify({ design: { opening: "<script>", sections: ["trust"], brand_color: "red" } })).design, normalizeDesign(null)) && parseDraft("{}").design === undefined);
const junk = [null, undefined, 5, "x", [], { opening: "evil", fonts: {}, sections: "trust", brand_color: "url(x)" }, { sections: ["trust", "trust", "about", "links", "reviews"] }, { sections: [...DEFAULT_SECTIONS, "extra"] }, { opening: ["type"] }];
check("plan data is untrusted: anything not on a list becomes 'not chosen'", junk.every((v) => same(normalizeDesign(v), normalizeDesign(null))) && same(normalizeSiteOptions({ design: junk[5] }).design, normalizeDesign(null)));
check("a brand color is only ever a plain color code", same(["#1F7A4D", "1f7a4d", "#abc", " #ABC "].map(normalizeBrandColor), ["#1f7a4d", "#1f7a4d", "#aabbcc", "#aabbcc"]) && ["", "red", "#12", "#12345", "#1234567", "#1f7a4d;}", "rgb(1,2,3)", null, 7, {}].every((v) => normalizeBrandColor(v) === ""));

// ---- mixing what was skipped
const briefFor = (design, extra = {}) => siteOptionsFromReport(readerFor([...designReportLines(design), ...briefOptionLines({ ...defaultBriefOptions, ...extra })]));
const mix = (businessName, businessType, design = EMPTY_DESIGN, extra = {}) => finishDesign(briefFor(design, extra), { businessName, businessType });
const oldBrief = finishDesign(siteOptionsFromReport(() => ""), { businessName: "Rivera", businessType: "Plumbing" });
check("a brief from before the mixer is never mixed: same options, same config, same page, byte for byte", same(oldBrief, DEFAULT_SITE_OPTIONS) && same(designConfig(oldBrief.design), {}) && applyDesign(home, oldBrief, "home") === home && applyDesignToBase64(btoa("plain"), oldBrief, "home") === btoa("plain"));
const trades = ["Plumbing", "Hair salon", "Restaurant", "Law firm", "Dog grooming", "Something nobody has heard of", ""];
const complete = (o) => fields.every((f) => valuesOf(f).includes(o.design[f])) && normalizeSections(o.design.sections).length === 5 && LOGO_SPOTS.includes(o.logo_spot) && !("mixer" in o);
const names = Array.from({ length: 200 }, (_, i) => `Business ${i}`);
const mixes = trades.map((t) => names.map((n) => mix(n, t)));
check("whatever a client skips is filled in, for every kind of business", mixes.flat().every(complete) && complete(mix("", "")));
check("the same business gets the same mix on every rebuild, however its name is typed", same(mix("Rivera Plumbing", "Plumbing"), mix("  rivera   PLUMBING ", "Plumbing")) && same(mix("Rivera", "Plumbing"), mix("Rivera", "Plumbing")));
const variety = mixes.map((list) => new Set(list.map((o) => JSON.stringify([o.logo_spot, o.design]))).size);
check("different businesses in the same trade get different sites (at least 150 different mixes among 200)", variety.every((n) => n >= 150), variety.join());
const twins = mixes.map((list) => { let equal = 0; for (let i = 1; i < list.length; i += 1) if (list[i].design.opening === list[i - 1].design.opening && list[i].design.fonts === list[i - 1].design.fonts && list[i].design.services === list[i - 1].design.services) equal += 1; return equal; });
check("two businesses in a row rarely share opening, lettering and services", twins.every((n) => n < 30), twins.join());
check("a real choice is never changed by the mix", every.every((d) => { const field = fields.find((f) => d[f]); return names.slice(0, 20).every((n) => mix(n, "Plumbing", d).design[field] === d[field]); }) && same(mix("A", "B", full).design, full) && LOGO_SPOTS.every((spot) => mix("A", "B", EMPTY_DESIGN, { logoSpot: spot }).logo_spot === spot));
const panel = ["header_panel", "opening_left"];
const suits = (o) => (panel.includes(o.logo_spot) ? ["split", "block"].includes(o.design.opening) : !(["centered", "behind"].includes(o.logo_spot) && ["split", "block"].includes(o.design.opening)));
check("a mixed logo spot always suits the opening, and a picked panel spot gets an opening with a panel", mixes.flat().every(suits) && names.every((n) => trades.every((t) => panel.every((spot) => suits(mix(n, t, EMPTY_DESIGN, { logoSpot: spot }))))));
check("'elegant and centered' stays elegant and centered, and a photo opening, footer logo or floating badge is never picked for someone", names.every((n) => { const o = mix(n, "Plumbing", EMPTY_DESIGN, { siteStyle: "signature" }); return o.design.opening === "centered" && ["classic", "crafted"].includes(o.design.fonts); }) && mixes.flat().every((o) => o.design.opening !== "photo" && !["footer", "badge", "bar_right"].includes(o.logo_spot)));
check("an own color left to us goes on a light page; a picked dark or light page wins", resolveColourMode(mix("A", "B", full).color_mode, "") === "light" && resolveColourMode(mix("A", "B", full, { colourMode: "dark" }).color_mode, "") === "dark");

// ---- own brand color: always readable
const rgb = (v) => (v.startsWith("#") ? [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)) : v.split(",").map(Number));
const lum = (v) => { const [r, g, b] = (Array.isArray(v) ? v : rgb(v)).map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const over = (top, under, share) => rgb(under).map((v, i) => v * (1 - share) + rgb(top)[i] * share);
const steps = [0, 51, 102, 153, 204, 255];
const colors = [...steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`))), "#1f7a4d", "#7a1f3d", "#ffd23f", "#777777", "#767676", "#0e7490"];
const unreadable = (palette) => ["dark", "light"].flatMap((mode) => {
  const p = palette[mode]; const pages = [p["--bg"], p["--bg-top"], p["--bg-deep"], p["--surface"]].flatMap((s) => [s, over(p["--ink"], s, 0.04)]);
  const words = ["--text", "--muted", "--accent", "--nav", "--em", "--meta", "--text-soft", "--faint", "--foot"].flatMap((name) => pages.filter((page) => contrast(p[name], page) < 4.5).map(() => `${mode} ${name}`));
  return [...words, ...["--button-start", "--button-end"].filter((b) => contrast(p["--on-button"], p[b]) < 4.5).map((b) => `${mode} ${b}`)];
});
const badColors = colors.filter((c) => unreadable(brandPalette(c)).length);
check(`every word and button stays readable (4.5 to 1 or better) for ${colors.length} brand colors, dark and light`, badColors.length === 0, badColors.slice(0, 4).map((c) => `${c}: ${[...new Set(unreadable(brandPalette(c)))].join(", ")}`).join(" | "));
check("control: a brand color used as it is for words is noticed", unreadable({ ...brandPalette("#ffd23f"), light: { ...brandPalette("#ffd23f").light, "--accent": "#ffd23f" } }).length > 0);
check("the main button is exactly the client's color", colors.every((c) => brandPalette(c).dark["--button-start"] === c && brandPalette(c).light["--button-start"] === c));
const themeVars = (/:root\[data-theme="bold_red"\] \{([^}]*)\}/.exec(base)?.[1].match(/--[a-z0-9-]+(?=:)/g) ?? []).sort();
check("an own color sets everything a theme sets, so nothing of the old theme shines through", themeVars.length > 15 && themeVars.every((v) => v in brandPalette("#1f7a4d").dark && v in brandPalette("#1f7a4d").light), themeVars.filter((v) => !(v in brandPalette("#1f7a4d").dark)).join());
check("the palette is plain color values with no way out of the style block", !/[<>"'\\]|url|import/.test(brandPaletteCss("#1f7a4d").replace(/"light"/g, "")) && brandPaletteCss("nonsense") === "");

// ---- the kind of business is read in whole words
{
  const openings = (type) => new Set(Array.from({ length: 60 }, (_, i) => finishDesign({ design: {}, mixer: true, logo_spot: "header" }, { businessName: `Shop ${i}`, businessType: type }).design.fonts));
  const like = (a, b) => [...openings(a)].sort().join() === [...openings(b)].sort().join();
  check("lawn care and carpet cleaning are trades, not a law firm or a pet shop", ["Lawn care", "Carpet cleaning", "Tree service", "Plumbers", "Auto repair", "House painting"].every((type) => like(type, "Roofing")) && !like("Lawn care", "Law firm") && !like("Carpet cleaning", "Pet shop"));
  check("the usual words still find their kind", ["Lawyer", "Paralegal services", "Dentists", "Real estate", "Accounting", "Taxes"].every((type) => like(type, "Law firm")) && ["Dog grooming", "Pets", "Childcare", "Veterinary clinic for pets"].slice(0, 3).every((type) => like(type, "Pet shop")) && ["Bakery", "Catering", "Coffee shop", "Bar"].every((type) => like(type, "Restaurant")) && ["Nails", "Eyelash studio", "Photography"].every((type) => like(type, "Hair salon")));
}

// ---- the saved page
const options = mix("Rivera", "Plumbing", full, { logoSpot: "bar_center" });
const pageOptions = normalizeSiteOptions(options);
const page = applyDesign(applyStaticOptions(home, pageOptions), pageOptions, "home");
const idsInOrder = (html) => ["trust-points", "services", "about", "creator-links", "reviews"].map((id) => [html.indexOf(`id="${id}"`), id]).sort((a, b) => a[0] - b[0]).map(([, id]) => id);
check("the planner's options survive the builder's own check", same(pageOptions.design, options.design) && pageOptions.logo_spot === options.logo_spot);
check("the saved page carries the look names before any script runs", /<html lang="en"[^>]* data-opening="block" data-services="tiles" data-fonts="crafted" data-corners="round" data-logo-size="large" data-bar="center" data-own-color="on">/.test(page) && page.indexOf('<style id="own-color">') > page.indexOf("./design.css") && page.indexOf('<style id="own-color">') < page.indexOf("</head>"));
check("the sections stand in the asked order, and every one is still there exactly once", same(idsInOrder(page), ["reviews", "about", "services", "creator-links", "trust-points"]) && idsInOrder(page).every((id) => page.split(`id="${id}"`).length === 2) && page.length > home.length && [...orderSections(home, full.sections)].sort().join("") === [...home].sort().join(""));
check("the untouched order leaves the page as it is, and so does a page that is not what we expect", orderSections(home, [...DEFAULT_SECTIONS]) === home && orderSections("<p>other</p>", full.sections) === "<p>other</p>" && orderSections(home.replace('id="reviews"', 'id="other"'), full.sections) === home.replace('id="reviews"', 'id="other"'));
check("other pages get the look but keep their own order", (() => { const services = read(`${dir}/services.html`); const out = applyDesign(services, pageOptions, "services"); return out.includes('data-fonts="crafted"') && out.replace(/<html[^>]*>/, "").replace(/ *<style id="own-color">.*<\/style>\n/, "") === services.replace(/<html[^>]*>/, ""); })());
const config = designConfig(options.design);
check("the site's settings file carries the same mix for the page's own script", same(config, { logoSize: "large", opening: "block", services: "tiles", fonts: "crafted", corners: "round", sections: full.sections, brandColor: "#1f7a4d" }) && same(designConfig(EMPTY_DESIGN), {}));

// ---- wiring
const portal = read("src/pages/ClientPortal.tsx"); const planner = read("supabase/functions/prepare-build-plan/index.ts"); const builder = read("supabase/functions/build-business-website/index.ts"); const picker = read("src/components/DesignMixer.tsx");
const wired = {
  "the setup form shows the mixer, saves it in the draft, restores it and writes it into both reports": () => portal.includes("<DesignMixer onChange={setDesign} value={design} />") && (portal.match(/\.\.\.designReportLines\(design\),\n\s+\.\.\.briefOptionLines\(/g) ?? []).length === 2 && portal.includes("if (draft.design) setDesign(draft.design);") && portal.includes("setDesign(designFromReport(") && portal.includes("creatorLinksText, design, colourMode, seo: seoPreference"),
  "the planner mixes with the business name and trade, and the builder writes the mix into the settings and the pages": () => /site_options: finishDesign\(siteOptionsFromReport\(.*\), \{ businessName, businessType \}\)/.test(planner) && builder.includes("...designConfig(siteOptions.design),") && builder.includes("applyDesignToBase64(applyStaticOptionsToBase64(fetched, pageOptions), pageOptions, pageId)"),
  "the mixer loads no picture but the scenes' own three, calls nothing, and every choice is a labelled control": () => !/<img|src=|fetch\(|supabase\./.test(picker.replace(/^import .*$/gm, "").replace(/<img alt="" height=\{150\} loading="lazy" src=\{SCENE_PICTURES\[option\.value\]\} width=\{240\} \/>/, "")) && picker.includes('role="radiogroup"') && picker.includes("aria-label={`Move ${labelOf(section)} up`}") && picker.includes('aria-live="polite"'),
};
for (const [name, ok] of Object.entries(wired)) check(name, ok());

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll design mixer checks passed.");
process.exit(failures ? 1 : 0);
