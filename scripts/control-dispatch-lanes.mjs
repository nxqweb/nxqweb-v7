// CONTROL RUN for scripts/test-dispatch-lanes.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the dispatcher, the function manifest, the parked patch and the plan to a throwaway
// folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const workflow = ".github/workflows/runtime-worker-dispatch.yml";
const manifest = "scripts/edge-function-manifest.mjs";
const patch = "docs/drafts/function-patches/dispatcher-add-missing-lanes.patch";
const plan = "docs/PRODUCTION_SCHEDULER_PLAN.md";
const copy = ["scripts/test-dispatch-lanes.mjs", workflow, manifest, patch, plan];
const mutants = [
  ["a NEW worker is added that nothing wakes (the exact mistake this guard exists for)", manifest, `entry("scan-client-file", false, "worker-token"),`, `entry("scan-client-file", false, "worker-token"),\n  entry("brand-new-worker-nobody-wakes", false, "worker-token"),`],
  ["an existing lane is removed from the dispatcher (its jobs would silently stop)", workflow, `          wake scan-client-file 2\n`, ``],
  ["a lane is added for a function that only the owner can call", workflow, `          wake run-website-maintenance 2\n`, `          wake run-website-maintenance 2\n          wake secure-owner-file-access 1\n`],
  ["a lane is listed twice", workflow, `          wake reconcile-domain 2\n`, `          wake reconcile-domain 2\n          wake reconcile-domain 2\n`],
  ["a known gap is fixed in the workflow but still listed as a gap", workflow, `          wake run-website-maintenance 2\n`, `          wake run-website-maintenance 2\n          wake apply-business-change-request 2\n`],
  ["the parked patch also echoes a secret", patch, `+          wake build-business-location-pages 1`, `+          wake build-business-location-pages 1\n+          echo "$NXQ_AUTOMATION_WORKER_TOKEN"`],
  ["the parked patch forgets one of the two missing lanes", patch, `+          wake build-business-location-pages 1\n`, ``],
  ["the plan stops saying it is only a plan", plan, `**Plan only:`, `**Done:`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-dispatch-control-"));
const functionDirs = fs.readdirSync("supabase/functions", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
function stage(dir) {
  for (const rel of copy) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); }
  for (const name of functionDirs) fs.mkdirSync(path.join(dir, "supabase/functions", name), { recursive: true });
}
const run = (dir) => spawnSync("node", ["scripts/test-dispatch-lanes.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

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
