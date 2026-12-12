// CONTROL RUN for scripts/test-site-languages.mjs (2026-12-09). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const FILE = "supabase/functions/_shared/site-languages.mjs";
const mutants = [
  ["Arabic stops being right-to-left", 'ar: { name: "Arabic", native: "العربية", dir: "rtl" }', 'ar: { name: "Arabic", native: "العربية", dir: "ltr" }'],
  ["a site can have any number of languages", "if (out.length === MAX_SITE_LANGUAGES) break;", ""],
  ["repeats are allowed", "if (code && !out.includes(code)) out.push(code);", "if (code) out.push(code);"],
  ["inherited names like constructor count as languages", "Object.hasOwn(LANGUAGES, base)", "base in LANGUAGES"],
  ["q=0 (not wanted) still counts", "x.weight > 0", "x.weight >= 0"],
  ["the weights are ignored", "b.weight - a.weight || ", ""],
  ["the default language no longer stays at the root", "!lang || lang === normalizeLanguage(defaultCode) ?", "!lang ?"],
  ["a path can climb out with dots", '.replace(/\\.\\.+/g, "")', ""],
  ["http origins make tags", 'u.protocol !== "https:" || ', ""],
  ["credentials in the origin are accepted", "u.username || u.password || ", ""],
  ["x-default is dropped", "tags.push(`<link rel=\"alternate\" hreflang=\"x-default\"", "void (`<link rel=\"alternate\" hreflang=\"x-default\""],
  ["unknown languages stop falling back to English in the html tag", 'normalizeLanguage(code) || "en"', 'normalizeLanguage(code) || "zz"'],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "control-site-languages-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, path.dirname(FILE)), { recursive: true });
  let text = fs.readFileSync(FILE, "utf8");
  if (mutant) { if (!text.includes(mutant[1])) { console.log(`SETUP ERROR  the text to break is not in the file: ${mutant[0]}`); process.exit(2); } text = text.replace(mutant[1], mutant[2]); }
  fs.writeFileSync(path.join(dir, FILE), text);
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-site-languages.mjs")], { env: { ...process.env, LANG_ROOT: dir }, encoding: "utf8" });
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
