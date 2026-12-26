// CONTROL RUN for scripts/test-page-plan.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the page-plan helper, the planner and the parked patch to a throwaway folder,
// breaks ONE rule at a time, and demands the test goes red for each (for the patch: a check about the RULE, not just "applies cleanly"). The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const helper = "supabase/functions/_shared/page-plan.mjs";
const patch = "docs/drafts/function-patches/prepare-build-plan.page-order.patch";
const copy = ["scripts/test-page-plan.mjs", helper, "supabase/functions/prepare-build-plan/index.ts", patch];
const mutants = [
  ["the cut goes back to removing names from the END (the original bug: Contact is lost)", helper, `  let kept = list;\n  for (const name of DROP_ORDER) {`, `  return list.slice(0, limit);\n  let kept = list;\n  for (const name of DROP_ORDER) {`],
  ["the least important names are no longer dropped first (the order is changed)", helper, `Object.freeze(["Reviews", "Service Areas", "About", "Services"])`, `Object.freeze(["Services", "About", "Service Areas", "Reviews"])`],
  ["the drop order is skipped entirely", helper, `    if (kept.length <= limit) break;\n    kept = kept.filter((page) => page !== name);`, `    if (kept.length <= limit) break;`],
  ["Home and Contact are no longer protected when the limit is tiny", helper, `const wanted = [...ALWAYS_KEEP.filter((name) => kept.includes(name)), ...kept.filter((name) => !ALWAYS_KEEP.includes(name))].slice(0, limit);`, `const wanted = kept.slice(0, limit);`],
  ["duplicate names are no longer removed", helper, `const list = [...new Set((Array.isArray(pages) ? pages : []).filter((name) => typeof name === "string" && name.length > 0))];`, `const list = (Array.isArray(pages) ? pages : []).filter((name) => typeof name === "string" && name.length > 0);`],
  ["a bad limit (0, -1, 1.5, NaN) is acted on instead of ignored", helper, `if (!Number.isSafeInteger(limit) || limit < 1 || list.length <= limit) return list;`, `if (list.length <= limit) return list;`],
  ["the suggestion changes (Service Areas needs 5 services instead of 4)", helper, `if (services.length >= 4) pages.splice(3, 0, "Service Areas");`, `if (services.length >= 5) pages.splice(3, 0, "Service Areas");`],
  ["the helper starts logging", helper, `export const ALWAYS_KEEP = Object.freeze(["Home", "Contact"]);`, `export const ALWAYS_KEEP = Object.freeze(["Home", "Contact"]);\nconsole.log("x");`],
  ["the patch keeps the old cut from the end", patch, "+      pages = limitPages(pages, pageLimit); // keeps Home and Contact; the old slice cut the list from the end and could drop Contact", "+      pages = pages.slice(0, pageLimit);"],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-page-plan-control-"));
function stage(dir) { for (const rel of copy) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); } }
const run = (dir) => spawnSync("node", ["scripts/test-page-plan.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const baseOk = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${baseOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baseOk) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = run(dir);
    const fails = result.stdout.split("\n").filter((l) => l.startsWith("FAIL"));
    const caught = result.status !== 0 && (file === patch ? fails.some((l) => !/applies cleanly/.test(l)) : fails.length > 0);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
