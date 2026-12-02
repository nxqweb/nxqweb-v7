// Offline test: every background worker is actually WOKEN by something (audit findings F4 and F9, docs/PRODUCTION_SCHEDULER_PLAN.md), 2026-12-03.
// Background work in NXQX is done by Edge functions that claim queued jobs, but a function only runs when something calls it. The staging dispatcher (a GitHub Actions schedule) wakes a list
// of "lanes" every 5 minutes. A worker that is missing from that list silently never runs, and its queued jobs just sit there. This test reads the dispatcher and the function manifest and
// demands that every worker-capable function is either a lane, or listed below WITH A REASON. A brand-new unscheduled worker turns it red.
// Two such workers exist today (KNOWN_GAPS); the fix is a parked patch for the workflow file (a gated file type). When the lanes are added, move them out of KNOWN_GAPS.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const workflowPath = ".github/workflows/runtime-worker-dispatch.yml";
const patchPath = "docs/drafts/function-patches/dispatcher-add-missing-lanes.patch";
const workflow = fs.readFileSync(workflowPath, "utf8");
const manifest = fs.readFileSync("scripts/edge-function-manifest.mjs", "utf8");
const lanesOf = (text) => [...text.matchAll(/^\s*wake ([a-z0-9-]+)(?: (\d+))?\s*$/gm)].map((m) => ({ name: m[1], count: Number(m[2] || 1) }));
const lanes = lanesOf(workflow);
const entries = [...manifest.matchAll(/entry\("([a-z0-9-]+)", (true|false), "([a-z-]+)"/g)].map((m) => ({ name: m[1], auth: m[3] }));
const workerCapable = entries.filter((e) => e.auth === "worker-token" || e.auth === "trusted-worker-or-owner").map((e) => e.name);
const functionDirs = fs.readdirSync("supabase/functions", { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith("_")).map((d) => d.name);

// Worker-capable functions that are deliberately NOT on the schedule, and why.
const EXEMPT = {
  "run-staging-evidence-suite": "staging proof only: started by hand through the manual staging workflow, never on a schedule",
  "prepare-commerce-reference-build-context": "no job queue: called on demand with the worker token (owner to confirm how it is triggered before launch)",
};
// Worker-capable functions that SHOULD be scheduled but are not today. Each has queued jobs that nothing processes. The fix is parked in docs/drafts/function-patches.
const KNOWN_GAPS = {
  "apply-business-change-request": "claims website_apply_change_request jobs that a database trigger queues for low-risk structured changes (phone, email, about text, add or remove services); nothing wakes it",
  "build-business-location-pages": "claims website_location_seo_refresh jobs queued when a multi-location (Enterprise) client changes locations; nothing wakes it",
};

check("the dispatcher's lane list was read (the workflow file still has 'wake <function> <count>' lines)", lanes.length >= 10, `${lanes.length} lanes`);
check("every lane is a real function folder and is in the function manifest", lanes.every((l) => functionDirs.includes(l.name) && entries.some((e) => e.name === l.name)), lanes.filter((l) => !functionDirs.includes(l.name) || !entries.some((e) => e.name === l.name)).map((l) => l.name).join(","));
check("every lane is a worker-capable function (an owner-only or public function would just refuse the call)", lanes.every((l) => workerCapable.includes(l.name)), lanes.filter((l) => !workerCapable.includes(l.name)).map((l) => l.name).join(","));
check("no lane is listed twice, and every lane is woken at least once per run", new Set(lanes.map((l) => l.name)).size === lanes.length && lanes.every((l) => l.count >= 1));
const laneNames = new Set(lanes.map((l) => l.name));
const unexplained = workerCapable.filter((n) => !laneNames.has(n) && !(n in EXEMPT) && !(n in KNOWN_GAPS));
check("EVERY worker-capable function is a lane, exempt with a reason, or a known gap (a new unscheduled worker turns this red)", unexplained.length === 0, `unscheduled and unexplained: ${unexplained.join(", ")}`);
check("every exemption and known gap names a real worker-capable function and gives a reason (no stale entries)", [...Object.entries(EXEMPT), ...Object.entries(KNOWN_GAPS)].every(([name, reason]) => workerCapable.includes(name) && reason.length > 20));
check("a known gap that has since become a lane is flagged so the list is kept honest", Object.keys(KNOWN_GAPS).every((n) => !laneNames.has(n)), Object.keys(KNOWN_GAPS).filter((n) => laneNames.has(n)).join(","));
check("no function is both exempt and a known gap", Object.keys(EXEMPT).every((n) => !(n in KNOWN_GAPS)));

// ---- the parked fix ----
const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
const fixed = Object.keys(KNOWN_GAPS).every((n) => laneNames.has(n)); // already adopted
const added = patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1));
check("the parked dispatcher patch exists, touches only the dispatcher workflow, and applies cleanly (checked, not applied)", fixed || (patch.length > 0 && (patch.match(/^diff --git/gm) || []).length === 1 && /^diff --git a\/\.github\/workflows\/runtime-worker-dispatch\.yml/m.test(patch) && spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0));
check("the patch adds exactly the known gaps as lanes, and nothing else (no secrets, no other step)", fixed || (JSON.stringify(lanesOf(added.join("\n")).map((l) => l.name).sort()) === JSON.stringify(Object.keys(KNOWN_GAPS).sort()) && added.length === Object.keys(KNOWN_GAPS).length && added.every((l) => /^\s*wake [a-z0-9-]+ \d+\s*$/.test(l)) && !patch.split("\n").some((l) => l.startsWith("-") && !l.startsWith("---"))));
check("with the patch applied there would be no known gap left", fixed || (() => { const after = new Set([...laneNames, ...lanesOf(added.join("\n")).map((l) => l.name)]); return Object.keys(KNOWN_GAPS).every((n) => after.has(n)); })());
check("today's dispatcher is NOT patched yet (workflow files are a gated file type: the owner approves the change)", fixed || !/wake apply-business-change-request/.test(workflow));

// ---- the plan ----
const plan = fs.existsSync("docs/PRODUCTION_SCHEDULER_PLAN.md") ? fs.readFileSync("docs/PRODUCTION_SCHEDULER_PLAN.md", "utf8") : "";
check("the scheduler plan exists, lists the lanes' total wake calls, and says it is a plan (nothing built or switched on)", plan.length > 500 && new RegExp(`${lanes.reduce((sum, l) => sum + l.count, 0)} wake`).test(plan) && /\*\*Plan only: nothing in this document is built/.test(plan) && /Production scheduling is NOT live/.test(plan));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll dispatcher lane checks passed (offline).");
process.exit(failures ? 1 : 0);
