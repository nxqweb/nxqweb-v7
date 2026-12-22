// CONTROL RUN for scripts/test-site-language-choice.mjs (2026-12-09). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["supabase/functions/_shared/design-mixer.mjs", "src/lib/websiteBrief.ts", "supabase/functions/_shared/site-options.mjs", "supabase/functions/_shared/site-languages.mjs", "supabase/functions/build-business-website/index.ts", "src/pages/ClientPortal.tsx"];
const B = "src/lib/websiteBrief.ts";
const E = "supabase/functions/_shared/site-options.mjs";
const mutants = [
  ["English-only writes a report line anyway", B, 'normalizeSiteLanguages(options.siteLanguages).join() !== "en"', "true"],
  ["the brief stops reading the languages back", B, 'siteLanguages: siteLanguagesFromLabel(read("Website languages")),', 'siteLanguages: ["en"],'],
  ["the Edge helper stops reading the report line", E, 'site_languages: languagesFromReportText(read("Website languages")),', 'site_languages: ["en"],'],
  ["the Edge helper trusts any plan data", E, "normalizeLanguageList(Array.isArray(source.site_languages) ? source.site_languages : [])", 'Array.isArray(source.site_languages) ? source.site_languages : ["en"]'],
  ["the brief allows any number of languages", B, "if (out.length === 3) break;", ""],
  ["the brief allows repeats", B, "&& !out.includes(code)", ""],
  ["the Edge helper no longer understands native names", E, "[[v.name.toLowerCase(), code], [v.native.toLowerCase(), code]]", "[[v.name.toLowerCase(), code]]"],
  ["the shared default can be changed", E, 'site_languages: Object.freeze(["en"])', 'site_languages: ["en"]'],
  ["the report label is no longer reserved", B, '"Website style", "Website languages", "Scr', '"Website style", "Scr'],
  ["the builder turns on the switcher", "supabase/functions/build-business-website/index.ts", "styleKey: siteOptions.site_style,", 'styleKey: siteOptions.site_style, languages: { default: "en" },'],
  ["the portal offers a picker", "src/pages/ClientPortal.tsx", 'const [scrollEffects, setScrollEffects] = useState<ScrollEffects>("off");', 'const [scrollEffects, setScrollEffects] = useState<ScrollEffects>("off"); const [siteLanguages, setSiteLanguages] = useState<string[]>([]);'],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "control-site-language-choice-"));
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
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-site-language-choice.mjs")], { env: { ...process.env, LCHOICE_ROOT: dir }, encoding: "utf8" });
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
