// CONTROL RUN for scripts/test-content-safety.mjs (2026-12-09). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const FILE = "supabase/functions/_shared/content-safety.mjs";
const mutants = [
  ["a category rule is deleted (drugs)", '  ["illegal_drugs", /\\b(buy|sell|selling|for sale|order|shop|vendor|deliver(?:y|ing)?)', '  ["illegal_drugs_off", /\\b(buy|sell|selling|for sale|order|shop|vendor|deliver(?:y|ing)?)'],
  ["the child-safety rule is deleted", '["child_safety", /', '["child_safety_off", /'],
  ["a bare alarming word now flags (shooting)", '["adult_content", /\\b(porn(?:ography)?|xxx|escort services?|explicit adult)\\b/i],', '["adult_content", /\\b(porn(?:ography)?|xxx|escort services?|explicit adult)\\b/i],\n  ["weapons", /shooting/i],'],
  ["invisible characters can hide a match", '.replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f\\u007f\\u200b-\\u200f\\u2060\\ufeff]/g, "")', ""],
  ["the field path is lost", "path ? `${path}.${key}` : key", "key"],
  ["the string limit is removed", "if (seen > MAX_STRINGS)", "if (false)"],
  ["the depth limit is removed", "if (depth > MAX_DEPTH) { yield [path, null]; return; }", ""],
  ["the decision always says pass", 'decision: findings.length ? "hold" : "pass"', 'decision: "pass"'],
  ["the excerpt is not capped", "text.slice(start, start + EXCERPT)", "text"],
  ["the result gains a ban field", "return { decision: findings.length", "return { ban: findings.length > 0, decision: findings.length"],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "control-content-safety-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, path.dirname(FILE)), { recursive: true });
  let text = fs.readFileSync(FILE, "utf8");
  if (mutant) { if (!text.includes(mutant[1])) { console.log(`SETUP ERROR  the text to break is not in the file: ${mutant[0]}`); process.exit(2); } text = text.replace(mutant[1], mutant[2]); }
  fs.writeFileSync(path.join(dir, FILE), text);
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-content-safety.mjs")], { env: { ...process.env, CONTENT_ROOT: dir }, encoding: "utf8" });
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
