// CONTROL RUN for scripts/test-starter-pages-adapter.mjs (2026-12-05). Copies the adapter to a throwaway folder, puts the old "at least 4 pages" rule back (once in each place) and demands the test goes red.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const rel = "supabase/functions/generate-business-build-plan/index.ts";
const original = fs.readFileSync(rel, "utf8");
const mutants = [
  ["the planner list minimum is back at 4 (input)", `"input.approved_pages", 3, 8, 80`, `"input.approved_pages", 4, 8, 80`],
  ["the contract list minimum is back at 4", `"contract.allowed_pages", 3, 8, 80`, `"contract.allowed_pages", 4, 8, 80`],
  ["the maximum is cut below the largest tier list (input)", `"input.approved_pages", 3, 8, 80`, `"input.approved_pages", 3, 3, 80`],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "starter-pages-control-"));
const run = (text, name) => { const dir = path.join(tmp, name); fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); return spawnSync("node", ["scripts/test-starter-pages-adapter.mjs"], { encoding: "utf8", env: { ...process.env, ADAPTER_ROOT: dir } }); };
let bad = 0;
const clean = run(original, "clean");
console.log(clean.status === 0 ? "PASS  untouched copy: test is green" : "FAIL  untouched copy: test is not green");
if (clean.status !== 0) bad += 1;
mutants.forEach(([name, from, to], i) => {
  const count = original.split(from).length - 1;
  if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); return; }
  const res = run(original.replace(from, () => to), `m${i}`);
  if (res.status === 0) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
});
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
