// Offline test for supabase/functions/_shared/site-languages.mjs (2026-12-09). LANG_ROOT lets the control run test a broken throwaway copy.
import path from "node:path";
import { pathToFileURL } from "node:url";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const root = path.resolve(process.env.LANG_ROOT || ".");
const m = await import(pathToFileURL(path.join(root, "supabase/functions/_shared/site-languages.mjs")).href);
const { LANGUAGES, MAX_SITE_LANGUAGES, normalizeLanguage, normalizeLanguageList, suggestLanguage, languagePath, hreflangTags, htmlAttributes } = m;

check("the first language set is English, Spanish, Portuguese, French, German, Japanese, Chinese, Korean, Arabic, Russian and Hindi", Object.keys(LANGUAGES).join() === "en,es,pt,fr,de,ja,zh,ko,ar,ru,hi");
check("Arabic is the only right-to-left language and everything has a native name", Object.entries(LANGUAGES).every(([k, v]) => v.native && v.name && v.dir === (k === "ar" ? "rtl" : "ltr")));
check("region and case variants map to the language; unknown or junk gives nothing", normalizeLanguage("es-MX") === "es" && normalizeLanguage(" PT_br ") === "pt" && normalizeLanguage("ZH-Hans-CN") === "zh" && ["", "xx", null, undefined, 5, "<script>", "constructor", "__proto__"].every((v) => normalizeLanguage(v) === ""));
check("a site has at most three languages, no repeats, supported only, the first is the default", normalizeLanguageList(["ja", "ja", "xx", "es", "fr", "de"]).join() === "ja,es,fr" && MAX_SITE_LANGUAGES === 3);
check("an empty or junk list means English, never empty", ["", null, [], ["xx"], 7].every((v) => normalizeLanguageList(v).join() === "en"));
check("a visitor's browser language is only a suggestion from what the site has", suggestLanguage("es-MX,es;q=0.9,en;q=0.8", ["en", "es"]) === "es" && suggestLanguage("ja", ["en", "es"]) === "en" && suggestLanguage("", ["fr", "en"]) === "fr");
check("preference order and weights are respected (q values), and q=0 means not wanted", suggestLanguage("fr;q=0.4,es;q=0.9", ["fr", "es", "en"]) === "es" && suggestLanguage("es;q=0,fr;q=0.1", ["en", "es", "fr"]) === "fr" && suggestLanguage("es;q=0", ["en", "es"]) === "en");
check("a giant or junk header cannot crash or hang it", suggestLanguage("x".repeat(50000), ["en", "es"]) === "en" && suggestLanguage(null, ["es"]) === "es" && suggestLanguage(";;;,,q=", ["en"]) === "en");
check("the default language stays at the root; others get a folder", languagePath("about.html", "en", "en") === "/about.html" && languagePath("/about.html", "es", "en") === "/es/about.html" && languagePath("index.html", "ar", "ja") === "/ar/index.html");
check("a path cannot climb out with dots", !languagePath("../../secret", "es", "en").includes(".."));
const tags = hreflangTags("https://example.com", "about.html", ["en", "es", "ar"]);
check("one hreflang tag per language plus x-default, pointing at the right address", tags.length === 4 && tags[0].includes('hreflang="en" href="https://example.com/about.html"') && tags[1].includes('hreflang="es" href="https://example.com/es/about.html"') && tags[3].includes('hreflang="x-default" href="https://example.com/about.html"'));
check("only a plain https origin makes tags (no http, paths, credentials, junk)", ["http://example.com", "https://u:p@example.com", "https://example.com/x", "https://example.com/?q=1", "not a url", "", null].every((o) => hreflangTags(o, "a.html", ["en"]).length === 0));
check("the html tag carries the language and direction", htmlAttributes("ar") === 'lang="ar" dir="rtl"' && htmlAttributes("es-MX") === 'lang="es" dir="ltr"' && htmlAttributes("zz") === 'lang="en" dir="ltr"' && htmlAttributes(undefined) === 'lang="en" dir="ltr"');
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll site language checks passed.");
