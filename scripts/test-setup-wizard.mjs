// The client's setup wizard (2026-12-21), offline: five steps, one-tap answers, what is still missing, and the live preview of the website before paying.
// The heart of it is DRIFT: the preview must say what the builder would really write, so this runs the builder's own buildSiteConfig (cut out of
// supabase/functions/build-business-website/index.ts) next to previewConfig on many clients and demands the same answer. Planted-bug controls included.
// The real-browser half (preview pixels vs the real template, the walk through the steps) is scripts/manual/setup-wizard-e2e.mjs.
import fs from "node:fs";
import { realAnswer, realLines } from "../supabase/functions/_shared/blank-answers.mjs";
import { stripTypeScriptTypes } from "node:module";
import { getBusinessIndustryPreset, getPresetServiceDescription } from "../supabase/functions/_shared/business-industry-presets.ts";
import * as defaultCopy from "../supabase/functions/_shared/business-default-copy.ts";
import { stagingFallback } from "../supabase/functions/_shared/build-plan-staging-fallback.ts";
import { normalizeSiteOptions, resolveColourMode, siteOptionsFromReport, SITE_THEME_KEYS, themeKeyFromStyle } from "../supabase/functions/_shared/site-options.mjs";
import { applyDesign, DESIGN_FIELDS, designConfig, designReportLines, EMPTY_DESIGN, finishDesign } from "../supabase/functions/_shared/design-mixer.mjs";
import { parseReviews, reviewsConfigExtra } from "../supabase/functions/_shared/reviews.mjs";
import { creatorLinksConfigExtra, parseCreatorLinks } from "../supabase/functions/_shared/creator-links.mjs";
import { pageCopyConfigExtra, pageCopyFor } from "../supabase/functions/_shared/page-copy.mjs";
import { suggestedPages } from "../supabase/functions/_shared/page-plan.mjs";
import { choosePages } from "../supabase/functions/_shared/multi-page.mjs";
import { backgroundOptions, briefOptionLines, colourModeOptions, colourThemeOptions, logoSpotOptions, parseDraft, siteStyleOptions } from "../src/lib/websiteBrief.ts";
import { listFromAnswer, NO_PREVIEW_BRAND, PLACEHOLDER_SERVICES, previewConfig, previewNotes, previewPages, renderPreviewPage } from "../src/lib/sitePreview.ts";
import { hasAnswerWord, minutesLeft, missingAnswers, normalizeStep, PAGE_WORDS, planPagesSentence, SETUP_STEPS, STYLE_WORDS, toggleAnswerWord } from "../src/lib/setupWizard.ts";

let failures = 0;
function check(name, ok, detail = "") {
  if (ok) console.log(`PASS  ${name}`);
  else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); }
}
const read = (path) => fs.readFileSync(path, "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const builderSource = read("supabase/functions/build-business-website/index.ts");
const plannerSource = read("supabase/functions/prepare-build-plan/index.ts");

// ---- the builder's and the planner's own code, run here
const cut = (source, start) => { const from = source.indexOf(start); const to = source.indexOf("\n}\n", from); if (from < 0 || to < 0) throw new Error(`not found: ${start}`); return source.slice(from, to + 3); };
function loadBuilder(source) {
  const themes = source.match(/^const supportedThemeKeys = .*$/m)[0];
  const code = stripTypeScriptTypes([themes, ...["clean(", "clipText(", "record(", "textList(", "serviceDescription(", "buildSiteConfig("].map((name) => cut(source, `function ${name}`))].join("\n"));
  const tools = { getBusinessIndustryPreset, getPresetServiceDescription, defaultCopy, normalizeSiteOptions, resolveColourMode, reviewsConfigExtra, creatorLinksConfigExtra, pageCopyConfigExtra, designConfig, realAnswer, realLines };
  return new Function(...Object.keys(tools), `${code}\nreturn buildSiteConfig;`)(...Object.values(tools));
}
const buildSiteConfig = loadBuilder(builderSource);
const listFromText = new Function(`${stripTypeScriptTypes(cut(plannerSource, "function clean(") + cut(plannerSource, "function listFromText("))}\nreturn listFromText;`)();

// The plan prepare-build-plan writes from the same answers when no AI words are in it (the preview is a first draft: AI and the team polish the words later).
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };
const planFor = (a) => ({
  business: { name: a.businessName, type: a.industry, service_area: a.locations, contact_phone: a.phone, contact_email: a.email },
  information_architecture: { primary_cta: "Contact us", secondary_cta: "View Services" }, services: listFromText(a.services), goals: a.brandNotes, desired_style: a.styleDirection, product_tier_key: a.tierKey,
  site_options: finishDesign(siteOptionsFromReport(readerFor([...designReportLines(a.design), ...briefOptionLines({ colourMode: a.colourMode, seo: true, smoothScroll: true, colourTheme: a.colourTheme, background: a.background, logoSpot: a.logoSpot, siteStyle: a.siteStyle })])), { businessName: a.businessName, businessType: a.industry }),
  reviews: parseReviews(a.reviewsText), creator_links: parseCreatorLinks(a.creatorLinksText), page_copy: pageCopyFor({ businessType: a.industry, industry: a.industry }),
});
// Only the parts a visitor sees; the rest of the builder's config is wiring (analytics, lead form, search text).
const seen = (config) => ({
  business: config.business, brand: { eyebrow: config.brand.eyebrow, headline: config.brand.headline, subheadline: config.brand.subheadline, primaryCta: config.brand.primaryCta, secondaryCta: config.brand.secondaryCta },
  services: config.services, trust: config.trust.points, about: config.about,
  design: { themeKey: config.design.themeKey, colorMode: config.design.colorMode, logoSpot: config.design.logoSpot, styleKey: config.design.styleKey, mix: config.design.mix ? designConfig(config.design.mix) : Object.fromEntries(["logoSize", "opening", "services", "fonts", "corners", "sections", "brandColor"].filter((k) => config.design[k]).map((k) => [k, config.design[k]])) },
  reviews: config.reviews ?? null, creatorLinks: config.creatorLinks ?? null, pageCopy: config.pageCopy ?? null,
});

const base = {
  businessName: "Oak & Ridge <Tree> Service", tierKey: "growth", industry: "Tree service", services: "Tree removal, Pruning\nStump grinding; Storm cleanup", locations: "Chico, California", phone: "(555) 010-2000",
  email: "client@example.com", brandNotes: "Family run & honest", styleDirection: "Clean, bold", reviewsText: "Fast and tidy - Sam, Chico\nGreat crew - Lee", creatorLinksText: "Our videos - https://youtube.com/@oak",
  colourMode: "recommend", colourTheme: "classic_navy", background: "recommend", logoSpot: "header_panel", siteStyle: "modern", design: EMPTY_DESIGN,
};
const industries = ["Tree service", "Dental office", "Podcast studio", "Restaurant", "Plumbing", "Law firm", "Hair salon", "Something nobody has heard of"];
const clients = [
  ...industries.map((industry) => ({ ...base, industry })),
  ...industries.map((industry) => ({ ...base, industry, locations: "", phone: "", email: "", reviewsText: "", creatorLinksText: "", tierKey: "starter" })),
  ...colourThemeOptions.flatMap((theme) => backgroundOptions.map((bg) => ({ ...base, colourTheme: theme.value, background: bg.value }))),
  ...colourModeOptions.flatMap((mode) => siteStyleOptions.flatMap((style) => logoSpotOptions.map((spot) => ({ ...base, colourMode: mode.value, siteStyle: style.value, logoSpot: spot.value })))),
  ...["Rivera", "Blue Drain", "Luna", "Pixel", "Stone & Co", "  Marta's   Kitchen "].flatMap((businessName) => industries.map((industry) => ({ ...base, businessName, industry, logoSpot: "mix" }))),
  ...Object.entries(DESIGN_FIELDS).flatMap(([field, { options }]) => options.flatMap((o) => ["mix", "opening_left", "footer"].map((logoSpot) => ({ ...base, logoSpot, design: { ...EMPTY_DESIGN, [field]: o.value } })))),
  ...["#7a1f3d", "#ffd23f", "#000000", "#ffffff"].flatMap((brand_color) => colourModeOptions.map((mode) => ({ ...base, colourMode: mode.value, design: { ...EMPTY_DESIGN, brand_color, sections: ["reviews", "about", "links", "services", "trust"] } }))),
  { ...base, services: Array.from({ length: 30 }, (_, i) => `Service ${i + 1}`).join(", ") },
];
const drift = (build, preview = previewConfig) => clients.filter((client) => !same(seen(build(planFor(client))), seen(preview(client))));
const drifted = drift(buildSiteConfig);
check(`the preview says exactly what the builder writes, for ${clients.length} different clients`, drifted.length === 0, drifted.length ? `${JSON.stringify(seen(buildSiteConfig(planFor(drifted[0]))))} vs ${JSON.stringify(seen(previewConfig(drifted[0])))}` : "");
check("the planner still writes the two button texts used above on every plan", plannerSource.includes('primary_cta: "Contact us",') && plannerSource.includes('secondary_cta: "View Services",'));
const plantedBuilder = (from, to) => { if (!builderSource.includes(from)) throw new Error(`control text is gone from the builder: ${from}`); return loadBuilder(builderSource.split(from).join(to)); };
check("control: a changed fallback headline in the builder is noticed", drift(plantedBuilder("clean(hero.headline) || industryPreset?.heroHeadline(businessName)", "clean(hero.headline) || businessName")).length > 0);
check("control: a builder that ignores the client's theme is noticed", drift(plantedBuilder("siteOptions.theme_key || ", "")).length > 0);
check("control: a builder that shows a different number of services is noticed", drift(plantedBuilder(".slice(0, 8) : []", ".slice(0, 6) : []")).length > 0);
check("control: a builder that forgets the design mixer is noticed", drift(plantedBuilder("...designConfig(siteOptions.design),", "")).length > 0);
check("control: a planner that mixes by another name is noticed", clients.some((client) => !same(finishDesign(siteOptionsFromReport(readerFor(designReportLines(null))), { businessName: client.businessName, businessType: client.industry }), finishDesign(siteOptionsFromReport(readerFor(designReportLines(null))), { businessName: "x", businessType: client.industry }))));
check("control: a preview that drops the reviews is noticed", drift(buildSiteConfig, (answers) => ({ ...previewConfig(answers), reviews: undefined })).length > 0);

const texts = ["", "  ", "a, b;c|d\ne \u2022 f", ",,a,,", "one", Array.from({ length: 40 }, (_, i) => `s${i}`).join("\n")];
check("services are split the same way as the planner splits them", texts.every((t) => same(listFromAnswer(t), listFromText(t))));
const styles = ["", "Gold and black", "green, calm", "Purple", "violet haze", "Clean, bold", "GOLD green", "navy and gold", "bold black and red", "tailored, inspired", "soft pastel", "earthy", "ocean"];
const fallbackTheme = (style) => stagingFallback({ request_fingerprint: "f", input: { business_name: "A", business_type: "B", service_area: "C", desired_style: style }, contract: { allowed_services: ["x"], allowed_pages: ["Home"], allowed_theme_keys: SITE_THEME_KEYS } });
check("with no theme tapped, the style words pick the same look as the planner's no-AI fallback", styles.every((s) => JSON.stringify(fallbackTheme(s)).includes(`"theme_key":"${themeKeyFromStyle(s)}"`)) && previewConfig({ ...base, colourTheme: "recommend", styleDirection: "bold black and red" }).design.themeKey === "bold_red" && themeKeyFromStyle("tailored, inspired") === "midnight_blue" && themeKeyFromStyle("Gold and black") === "charcoal_gold");
check("the preview has exactly the pages the plan builds, on every tier", ["starter", "growth", "intelligence", "enterprise"].every((tierKey) => industries.every((industry) => same(previewPages({ services: base.services, industry, tierKey }), choosePages(suggestedPages(listFromText(base.services), industry), tierKey)))) && previewPages({ ...base, tierKey: "starter" }).length === 3 && previewPages(base).includes("about"));

// ---- the page itself
const dir = "templates/business-v2";
const template = { pages: Object.fromEntries(["home", "services", "about", "contact"].map((id) => [id, read(`${dir}/${id === "home" ? "index" : id}.html`)])), styles: read(`${dir}/styles.css`), design: read(`${dir}/design.css`), a11y: read(`${dir}/a11y.css`) };
const empty = { ...base, businessName: "", industry: "", services: "", locations: "", phone: "", email: "", brandNotes: "", styleDirection: "", reviewsText: "", creatorLinksText: "", colourTheme: "recommend", tierKey: "starter" };
const brands = [NO_PREVIEW_BRAND, { logoUrl: "blob:https://portal.example/1", logoTone: "light", logoShowName: false, background: "aurora", backgroundUrl: "" }, { logoUrl: "https://files.example/l.png?a=1&b=2", logoTone: "", logoShowName: true, background: "image", backgroundUrl: "https://files.example/b.jpg?t=1" }];
const rendered = [...clients, empty].flatMap((client) => brands.flatMap((brand) => { const pages = previewPages(client); return pages.map((id) => ({ client, id, brand, ...renderPreviewPage(template, previewConfig(client), id, pages, { brand, mode: "light" }) })); }));
const holes = rendered.filter((page) => page.missing.length);
check(`every part of the real template is found and filled in (${rendered.length} pages drawn)`, holes.length === 0, holes.length ? `${holes[0].id}: ${holes[0].missing}` : "");
check("no page carries a script, a working link, a form address or an outside style sheet", rendered.every(({ html }) => !/<script/i.test(html) && !/<a\b[^>]*\shref=/i.test(html) && !/<form\b[^>]*\saction=/i.test(html) && !/<link rel="stylesheet"/i.test(html)));
check("the preview page carries the very same look names, own color and section order as the page the builder saves", rendered.filter((p) => p.brand === brands[0]).every(({ client, id, html }) => { const { design } = previewConfig(client); const built = applyDesign(template.pages[id], { logo_spot: design.logoSpot, design: design.mix }, id); const names = built.match(/<html lang="en"([^>]*)>/)[1]; const order = (h) => ["trust-points", "services", "about", "creator-links", "reviews"].map((s) => h.indexOf(`id="${s}"`)).map((at, _i, all) => all.filter((other) => other >= 0 && other < at).length).join(); return html.includes(`<html lang="en"${names} data-`) && order(html) === order(built) && built.includes('id="own-color"') === html.includes('id="own-color"') && (!html.includes('id="own-color"') || html.indexOf('id="own-color"') > html.indexOf("<style>:root")); }));
check("the business name, every service and the review are on the page, as text", (() => { const home = rendered.find((p) => p.client === clients[0] && p.id === "home").html; return home.includes("Oak &amp; Ridge &lt;Tree&gt; Service") && ["Tree removal", "Pruning", "Stump grinding"].every((s) => home.includes(`<h3>${s}</h3>`)) && home.includes("Fast and tidy"); })());
const hostile = `"><img src=x onerror=alert(1)><script>alert(1)</script>$& $1 </style>`;
const attack = { ...base, businessName: hostile, industry: hostile, services: hostile, locations: hostile, phone: hostile, email: hostile, brandNotes: hostile, reviewsText: `${hostile} - ${hostile}`, creatorLinksText: `${hostile} - https://example.com/${encodeURIComponent(hostile)}` };
const attackBrand = { logoUrl: hostile, logoTone: "", logoShowName: true, background: "image", backgroundUrl: `x");}</style><script>alert(1)</script>` };
check("whatever a client types stays text: no tag, no script, no way out of the style block", siteStyleOptions.every(({ value }) => previewPages(attack).every((id) => { const { html } = renderPreviewPage(template, previewConfig({ ...attack, siteStyle: value }), id, previewPages(attack), { brand: attackBrand }); return !/<script|<img src=x|onerror=alert\(1\)>(?!&)/i.test(html) && (html.match(/<\/style>/g) || []).length === 1 && html.includes("&lt;img src=x onerror=alert(1)&gt;"); })));
check("before anything is typed the page says what will go there and invents no service", (() => { const home = rendered.find((p) => p.client === empty && p.id === "home").html; return PLACEHOLDER_SERVICES.every((s) => home.includes(s)) && home.includes("Your business"); })());
check("every theme the client can tap is drawn in the preview in its own colors, and the page carries it", colourThemeOptions.filter((o) => o.value !== "recommend").every((o) => { const client = { ...base, colourTheme: o.value }; const config = previewConfig(client); return config.design.themeKey === siteOptionsFromReport(readerFor([`Website colour theme: ${o.label}`])).theme_key && template.styles.includes(`:root[data-theme="${config.design.themeKey}"]`) && renderPreviewPage(template, config, "home", previewPages(client)).html.includes(`data-theme="${config.design.themeKey}"`); }));
check("the preview says what it cannot show (colors in words, gradient, photo, a logo panel without a panel opening) and stays quiet otherwise", colourThemeOptions.every((o) => previewNotes({ ...base, colourTheme: o.value }, "").length === 0) && /colors you described.*My own brand color/i.test(previewNotes({ ...base, colourTheme: "recommend" }, "rose pink").join()) && ["gradient", "photo"].every((background) => /background/.test(previewNotes({ ...base, background }, "").join())) && /above the headline/.test(previewNotes({ ...base, design: { ...EMPTY_DESIGN, opening: "type" } }, "").join()));

// ---- the steps
check("five steps that add up to the 10 minutes the page promises", SETUP_STEPS.length === 5 && SETUP_STEPS.every((s, i) => s.step === i + 1) && minutesLeft(1) === 10 && minutesLeft(5) === 1);
check("a saved step is only ever 1 to 5, anything else starts at step 1", [1, 2, 3, 4, 5].every((s) => normalizeStep(s) === s && parseDraft(JSON.stringify({ step: s })).step === s) && [0, 6, 2.5, "3", null, undefined, NaN, {}].every((s) => normalizeStep(s) === 1 && parseDraft(JSON.stringify({ step: s })).step === undefined));
check("tapping a word adds it, tapping again takes it out, and typed text stays as it was", [...STYLE_WORDS, ...PAGE_WORDS].every((w) => toggleAnswerWord("", w) === w && toggleAnswerWord(w, w) === "" && toggleAnswerWord(toggleAnswerWord("navy, like my truck", w), w) === "navy, like my truck") && toggleAnswerWord("Home, about, Contact", "About") === "Home, Contact" && toggleAnswerWord("Home,", "FAQ") === "Home, FAQ" && toggleAnswerWord("Home\nAbout\nContact", "Home") === "About\nContact");
check("a word inside another word does not count as tapped", !hasAnswerWord("Homepage, Aboutness", "Home") && hasAnswerWord("services , HOME", "home"));
check("the plan sentence names the pages", planPagesSentence("Starter", ["Home", "Services", "Contact"]).includes("Home, Services and Contact"));

// ---- wired into the portal
const wizardSource = read("src/lib/setupWizard.ts");
const portal = read("src/pages/ClientPortal.tsx");
const panels = (src) => [1, 2, 3, 4, 5].map((n) => { const from = src.indexOf(`data-testid="setup-panel-${n}"`); const to = n < 5 ? src.indexOf(`data-testid="setup-panel-${n + 1}"`) : src.indexOf("<SetupWizardNav", from); return from > 0 && to > from ? src.slice(from, to) : ""; });
const submitCode = (src) => src.slice(src.indexOf("async function submitWebsiteSetup("), src.indexOf("if (!agreementAccepted) return", src.indexOf("async function submitWebsiteSetup(")));
const requiredFields = missingAnswers({ industry: "", services: " ", brandNotes: "", locations: "", businessPhone: " ", styleDirection: "", pagesNeeded: "\n" });
const rules = {
  "every required answer sits on the step the missing list sends the client to": (src) => requiredFields.length === 7 && requiredFields.every((f) => panels(src)[f.step - 1].includes(`id="${f.fieldId}"`)),
  "the missing list holds the same answers the send button insists on": (src) => ["cleanIndustry", "cleanServices", "cleanPagesNeeded", "cleanStyleDirection", "cleanBrandNotes", "cleanLocations", "cleanBusinessPhone"].every((name) => submitCode(src).includes(`if (!${name}) return setErrorMessage(`)) && (submitCode(src).match(/if \(!clean[A-Za-z]+\) return setErrorMessage\(/g) || []).length === requiredFields.length,
  "steps are hidden, not removed, so nothing typed is lost between them": (src) => [1, 2, 3, 4, 5].every((n) => src.includes(`data-testid="setup-panel-${n}" hidden={setupStep !== ${n}}`)),
  "the step is saved with the answers and restored": (src) => /step: setupStep,/.test(src) && src.includes("if (draft.step) goToStep(normalizeStep(draft.step));"),
  "sending stays locked until the plan is active, and only the last step sends": (src) => /disabled=\{isSubmittingSetup \|\| !client \|\| !planActive\} onClick=\{\(\) => void submitWebsiteSetup\(\)\}/.test(panels(src)[4]) && (src.match(/submitWebsiteSetup\(\)\}/g) || []).length === 1,
  "no plan can be picked in the wizard": (src) => !/setSelectedPackage/.test(panels(src).join("")) && panels(src)[4].includes("It never changes your plan or price"),
  "the preview is only offered where the site is built from this template": (src) => src.includes('const showSitePreview = flow.family === "business";') && /\{showSitePreview \? \(\s*<aside/.test(src),
};
for (const [name, rule] of Object.entries(rules)) check(name, rule(portal));
const plant = (label, name, from, to) => check(`control: ${label}`, portal.includes(from) && rules[name](portal.split(from).join(to)) === false);
plant("moving a required field to another step is noticed", "every required answer sits on the step the missing list sends the client to", 'id="style-direction"', 'id="style-x"');
plant("a new required answer that the list does not know is noticed", "the missing list holds the same answers the send button insists on", "    if (!cleanServices) return setErrorMessage(", '    if (!cleanCompetitors) return setErrorMessage("x");\n    if (!cleanServices) return setErrorMessage(');
plant("a step that is taken off the page is noticed", "steps are hidden, not removed, so nothing typed is lost between them", "hidden={setupStep !== 3}", "");
plant("forgetting to save the step is noticed", "the step is saved with the answers and restored", "step: setupStep,", "");
plant("an unlocked send button is noticed", "sending stays locked until the plan is active, and only the last step sends", "|| !client || !planActive}", "|| !client}");
plant("a preview for every product line is noticed", "the preview is only offered where the site is built from this template", 'flow.family === "business"', "true");
const frame = read("src/components/SitePreview.tsx");
check("the preview frame may not run scripts, open windows or send forms", same(frame.match(/sandbox=\S+/g), ['sandbox="allow-same-origin"']) && !/dangerouslySetInnerHTML|innerHTML\s*=/.test(frame));
check("the preview code never calls the network, storage or a price", [read("src/lib/sitePreview.ts"), wizardSource, frame].every((src) => !/\bfetch\(|localStorage|supabase\.|\.rpc\(|price/i.test(src.replace(/^import .*$/gm, ""))));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll setup wizard checks passed.");
process.exit(failures ? 1 : 0);
