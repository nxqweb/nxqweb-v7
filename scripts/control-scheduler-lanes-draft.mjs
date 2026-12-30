// CONTROL RUN for scripts/test-scheduler-lanes-draft.mjs (2026-12-04): breaks ONE thing in a throwaway copy of the draft or the dispatcher workflow and demands the guard goes red.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const draftFile = "docs/drafts/migrations/17_scheduler_lanes.sql";
const flowFile = ".github/workflows/runtime-worker-dispatch.yml";
const draft = fs.readFileSync(draftFile, "utf8");
const flow = fs.readFileSync(flowFile, "utf8");
const mutants = [
  ["a lane is missing from the draft", "draft", `  ('run-backup-restore-drill', 'housekeeping', '{}', 86400)\n`, `  ('run-backup-restore-drill-x', 'housekeeping', '{}', 86400)\n`],
  ["the dispatcher gains a lane the draft does not know", "flow", `wake run-backup-restore-drill 1`, `wake run-backup-restore-drill 1\n          wake provision-storefront-two 1`],
  ["a queue lane waits for a job kind its function never claims", "draft", `array['prepare_build_plan']`, `array['prepare_build_plan_x']`],
  ["a housekeeping lane is given a job kind", "draft", `('provision-storefront', 'housekeeping', '{}', 300)`, `('provision-storefront', 'housekeeping', array['x_job'], 300)`],
  ["a queue lane is only checked every five minutes", "draft", `array['domain_reconcile'], 60)`, `array['domain_reconcile'], 300)`],
  ["the draft starts making a web call", "draft", `create table if not exists public.nxq_scheduler_call_log`, `select net.http_post('x');\ncreate table if not exists public.nxq_scheduler_call_log`],
  ["the switch is seeded ON", "draft", `values (true, false) on conflict`, `values (true, true) on conflict`],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sched-control-"));
const run = (d, f) => { fs.writeFileSync(path.join(tmp, "d.sql"), d); fs.writeFileSync(path.join(tmp, "f.yml"), f); return spawnSync("node", ["scripts/test-scheduler-lanes-draft.mjs"], { encoding: "utf8", env: { ...process.env, SCHEDULER_DRAFT: path.join(tmp, "d.sql"), SCHEDULER_WORKFLOW: path.join(tmp, "f.yml") } }); };
let bad = 0;
if (run(draft, flow).status === 0) console.log("PASS  untouched copy: guard is green"); else { bad += 1; console.log("FAIL  untouched copy: guard is not green"); }
for (const [name, where, from, to] of mutants) {
  const src = where === "draft" ? draft : flow;
  if (src.split(from).length - 1 !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built: ${name}`); continue; }
  const out = where === "draft" ? run(draft.replace(from, () => to), flow) : run(draft, flow.replace(from, () => to));
  if (out.status === 0) { bad += 1; console.log(`FAIL  guard stayed green when: ${name}`); } else console.log(`PASS  guard went red when: ${name}`);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
