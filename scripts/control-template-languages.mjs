// CONTROL RUN for scripts/test-template-languages.mjs (2026-12-09). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["templates/business-v2/app.js", "templates/business-v2/styles.css", "templates/business-v2/index.html", "templates/business-v2/services.html", "templates/business-v2/about.html", "templates/business-v2/contact.html", "supabase/functions/_shared/site-languages.mjs"];
const A = "templates/business-v2/app.js";
const mutants = [
  ["a hard-coded left text alignment is added to the work items", "templates/business-v2/styles.css", "font: inherit; text-align: start;", "font: inherit; text-align: left;"],
  ["the template's Spanish name drifts from the shared list", A, "es: ['Español', 'ltr']", "es: ['Espanol', 'ltr']"],
  ["Arabic is no longer right to left in the template", A, "['العربية', 'rtl']", "['العربية', 'ltr']"],
  ["the default language is no longer at the root", A, "code === fallback ? '/' :", "false ? '/' :"],
  ["a site can show any number of languages", A, "if (list.length === 3) break;", ""],
  ["a one-language site still gets a switcher", A, "list.length < 2 ||", "list.length < 1 ||"],
  ["the page you are on is suggested to you", A, "suggest = code === current ? '' : code;", "suggest = code;"],
  ["a visitor who already chose still gets the hint", A, "if (!alreadyChose) {", "if (true) {"],
  ["an unknown language code is accepted", A, "Object.hasOwn(LANG_META, code) ? code : ''", "code"],
  ["the config can supply a link", A, "href: `${code === fallback", "href: languages.href || `${code === fallback"],
  ["the link text is set as html", A, "a.textContent = link.label;", "a.innerHTML = link.label;"],
  ["the page redirects the visitor", A, "nav.hidden = false;\n}", "nav.hidden = false;\n  window.location.href = model.links[0].href;\n}"],
  ["blocked storage can break the page", A, "try { localStorage.setItem('nxq-language', link.code); } catch { /* ignore */ }", "localStorage.setItem('nxq-language', link.code);"],
  ["the glue is never run", A, "applyLanguages(siteConfig.languages, pageId);", ""],
  ["a page loses its switcher slot", "templates/business-v2/about.html", 'id="language-switcher"', 'id="language-switcher-x"'],
  ["the switcher tap size shrinks", "templates/business-v2/styles.css", ".lang-switch a { min-height: 44px;", ".lang-switch a { min-height: 30px;"],
  ["the shared list loses a language", "supabase/functions/_shared/site-languages.mjs", '  hi: { name: "Hindi", native: "हिन्दी", dir: "ltr" },\n', ""],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "control-template-languages-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  for (const f of files) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  if (mutant) {
    const [, file, from, to] = mutant;
    const target = path.join(dir, file);
    const text = fs.readFileSync(target, "utf8");
    if (!text.includes(from)) { console.log(`SETUP ERROR  the text to break is not in ${file}: ${from.slice(0, 70)}`); process.exit(2); }
    fs.writeFileSync(target, text.replace(from, to));
  }
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-template-languages.mjs")], { env: { ...process.env, TLANG_ROOT: dir }, encoding: "utf8" });
let bad = 0;
const base = run(stage("clean", null));
if (base.status !== 0) { bad += 1; console.log("FAIL  the untouched copy is not green\n" + base.stdout); } else console.log("PASS  the untouched copy is green");
for (const m of mutants) {
  const r = run(stage(m[0].replace(/\W+/g, "-").slice(0, 40), m));
  if (r.status === 0) { bad += 1; console.log(`FAIL  the test stayed green when: ${m[0]}`); } else console.log(`PASS  the test goes red when: ${m[0]}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.log(`\n${bad} control(s) failed.`); process.exit(1); }
console.log("\nAll controls behaved: every planted bug was caught.");
