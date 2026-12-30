// Offline test for the language switcher in templates/business-v2 (2026-12-09). The REAL languageModel() is cut out of app.js and run here; planted-bug controls prove each rule can fail.
// TLANG_ROOT lets the control run test a broken throwaway copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const root = path.resolve(process.env.TLANG_ROOT || ".");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const app = read("templates/business-v2/app.js");
const css = read("templates/business-v2/styles.css");
const shared = await import(pathToFileURL(path.join(root, "supabase/functions/_shared/site-languages.mjs")).href);

const pageFiles = (app.match(/const PAGE_FILES = Object\.freeze\(\{[^}]*\}\);/) || [""])[0];
const meta = (app.match(/const LANG_META = Object\.freeze\(\{[\s\S]*?\n\}\);/) || [""])[0];
const fnText = (app.match(/function languageModel\([\s\S]*?\n\}\n/) || [""])[0];
const model = fnText && meta && pageFiles ? new Function(`${pageFiles}\n${meta}\n${fnText}\nreturn languageModel;`)() : null;
check("the template has the language list and the model function", Boolean(model));
if (!model) { console.log("\nstopping: nothing to test"); process.exit(1); }

const langs = { default: "en", current: "es", available: ["en", "es", "ar"] };
check("the template's language list is exactly the shared one (names, native names, direction)", Object.entries(shared.LANGUAGES).every(([code, v]) => new RegExp(`${code}: \\['${v.native}', '${v.dir}'\\]`).test(meta)) && (meta.match(/: \['/g) || []).length === Object.keys(shared.LANGUAGES).length);
check("a Spanish page: language, direction and one link per language, the default at the root and the others in their folder", (() => { const m = model(langs, "about", [], false); return m.lang === "es" && m.dir === "ltr" && m.links.map((l) => l.href).join() === "/about.html,/es/about.html,/ar/about.html" && m.links.filter((l) => l.current).map((l) => l.code).join() === "es"; })());
check("Arabic pages read right to left", model({ ...langs, current: "ar" }, "home", [], false).dir === "rtl");
check("the home page links go to index.html", model(langs, "home", [], false).links[0].href === "/index.html");
check("one language, a bad config or an unknown page means no switcher at all", [null, undefined, "x", 5, [], {}, { available: ["en"] }, { default: "en", current: "en", available: ["en", "xx"] }, { ...langs, current: "ja" }].every((c) => model(c, "home", [], false) === null) && model(langs, "nope", [], false) === null);
check("at most three languages, no repeats, junk ignored", model({ default: "en", current: "en", available: ["en", "en", "es", "fr", "de", "zz"] }, "home", [], false).links.map((l) => l.code).join() === "en,es,fr");
check("a junk current language falls back to the default language", model({ default: "en", current: "zz", available: ["en", "es"] }, "home", [], false).lang === "en");
check("nothing from the config can become a link: only fixed paths and fixed names", (() => { const m = model({ default: "en", current: "en", available: ["en", "es"], extra: "javascript:alert(1)", href: "//evil.com" }, "home", [], false); return m.links.every((l) => /^\/(es\/)?index\.html$/.test(l.href)); })());
check("the browser's preferred language is only a hint on a language the site has, never the page you are on", model(langs, "home", ["fr", "ar", "es"], false).suggest === "ar" && model(langs, "home", ["es"], false).suggest === "" && model(langs, "home", ["fr"], false).suggest === "" && model(langs, "home", ["ES-mx"], false).suggest === "");
check("once the visitor has chosen a language there is no more hint", model(langs, "home", ["ar"], true).suggest === "");
check("a junk or huge preference list cannot crash it", model(langs, "home", Array.from({ length: 5000 }, () => "zz"), false).suggest === "" && model(langs, "home", null, false).suggest === "" && model(langs, "home", [null, 5, {}], false).suggest === "");

// the page glue
const glue = (app.match(/function applyLanguages\([\s\S]*?\n\}\n/) || [""])[0];
check("the glue sets the page language and direction, builds the links as text, and remembers the choice without ever redirecting", /document\.documentElement\.lang = model\.lang/.test(glue) && /document\.documentElement\.dir = model\.dir/.test(glue) && /textContent = link\.label/.test(glue) && /localStorage\.setItem\('nxq-language'/.test(glue) && !/location\.(href|replace|assign)|window\.location/.test(glue) && !/innerHTML/.test(glue));
check("storage that is blocked cannot break the page (both uses are guarded)", (glue.match(/try \{/g) || []).length >= 2);
check("the glue runs on every page, with the language settings from the config", /applyLanguages\(siteConfig\.languages, pageId\);/.test(app));
for (const f of ["index", "services", "about", "contact"]) check(`${f}.html has the hidden switcher slot, once`, (read(`templates/business-v2/${f}.html`).match(/id="language-switcher"[^>]*hidden/g) || []).length === 1);
check("the switcher has styles: a 44px tap size, a hidden state, a current marker and the suggestion dot", /\.lang-switch a \{[^}]*min-height: 44px/.test(css) && /\.lang-switch\[hidden\] \{ display: none; \}/.test(css) && /aria-current="true"/.test(css) && /\.is-suggested::after/.test(css));
check("right-to-left safe: the template styles never hard-code left or right text alignment (use start/center so Arabic mirrors)", !/text-align:\s*(left|right)/.test(css));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll template language checks passed.");
