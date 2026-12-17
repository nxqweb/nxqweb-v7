// Offline test for the website LANGUAGES choice carried through the pipeline (2026-12-09): brief -> report line "Website languages: ..." -> Edge helper -> plan.site_options.site_languages.
// NOT offered in the portal and NOT written into the site yet: the builder does not make per-language copies, so a switcher would point at pages that do not exist (guarded below).
// LCHOICE_ROOT lets the control run test a broken throwaway copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const root = path.resolve(process.env.LCHOICE_ROOT || ".");
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const { briefOptionLines, briefOptionsFromReport, defaultBriefOptions, siteLanguageOptions, normalizeSiteLanguages } = await load("src/lib/websiteBrief.ts");
const { siteOptionsFromReport, normalizeSiteOptions, languagesFromReportText, DEFAULT_SITE_OPTIONS } = await load("supabase/functions/_shared/site-options.mjs");
const shared = await load("supabase/functions/_shared/site-languages.mjs");
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };
const lines = (siteLanguages) => briefOptionLines({ ...defaultBriefOptions, siteLanguages });

check("the brief offers exactly the shared language list (codes and English names)", siteLanguageOptions.map((o) => `${o.value}:${o.label}`).join() === Object.entries(shared.LANGUAGES).map(([c, v]) => `${c}:${v.name}`).join());
check("the default (English only, or nothing) writes no report line, so old reports and sites do not change", !lines(["en"]).some((l) => l.startsWith("Website languages")) && !lines(undefined).some((l) => l.startsWith("Website languages")) && !briefOptionLines({ ...defaultBriefOptions }).some((l) => l.startsWith("Website languages")));
check("a chosen list is written as one readable line, the first is the default", lines(["es", "ar"]).includes("Website languages: Spanish, Arabic") && lines(["en", "es"]).includes("Website languages: English, Spanish"));
check("the line is read back by the brief and by the Edge helper, in the same order", (() => { const r = readerFor(lines(["ja", "en", "ko"])); return briefOptionsFromReport(r).siteLanguages.join() === "ja,en,ko" && siteOptionsFromReport(r).site_languages.join() === "ja,en,ko"; })());
check("a report with no line, or a junk one, means English only", siteOptionsFromReport(() => "").site_languages.join() === "en" && siteOptionsFromReport((l) => (l === "Website languages" ? "Klingon, <script>" : "")).site_languages.join() === "en" && briefOptionsFromReport(() => "").siteLanguages.join() === "en");
check("at most three languages, no repeats, in both the brief and the Edge helper", normalizeSiteLanguages(["es", "es", "fr", "de", "ja"]).join() === "es,fr,de" && languagesFromReportText("Spanish, Spanish, French, German, Japanese").join() === "es,fr,de");
check("the Edge helper also understands the language's own name", languagesFromReportText("Español; 日本語").join() === "es,ja");
check("plan data is untrusted: only supported codes, never more than three, never a non-list", normalizeSiteOptions({ site_languages: ["fr", "xx", "<x>", "de"] }).site_languages.join() === "fr,de" && [null, "es", 5, {}, { 0: "es" }].every((v) => normalizeSiteOptions({ site_languages: v }).site_languages.join() === "en"));
check("the shared defaults cannot be changed by whoever gets the result", (() => { const a = normalizeSiteOptions({}); a.site_languages.push("zz"); return normalizeSiteOptions({}).site_languages.join() === "en" && Object.isFrozen(DEFAULT_SITE_OPTIONS.site_languages) && siteOptionsFromReport(() => "").site_languages !== DEFAULT_SITE_OPTIONS.site_languages; })());
check("free text cannot pose as the report line (the label is reserved)", /"Website languages"/.test(read("src/lib/websiteBrief.ts")) && /RESERVED[\s\S]{0,400}"Website languages"|"Website languages"[\s\S]{0,400}"Scroll effects"/.test(read("src/lib/websiteBrief.ts")));
// guards for what is NOT done yet
const builder = read("supabase/functions/build-business-website/index.ts");
check("GUARD: the builder does not turn on the template's switcher yet (no per-language copies exist, so links would be broken)", !/\blanguages\s*:/.test(builder) && !/site_languages/.test(builder));
check("GUARD: the portal does not offer a language picker yet (it would promise something the builder cannot deliver)", !/siteLanguages|LanguagePicker|setSiteLanguages/.test(read("src/pages/ClientPortal.tsx")));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll language choice checks passed.");
