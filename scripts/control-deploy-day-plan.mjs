// CONTROL RUN for scripts/test-deploy-day-plan.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the parts of the repo the test reads to a throwaway folder, breaks ONE thing
// at a time (a forgotten item, a missing reason, a dead file name, a lost safety rule, a wrong number, the preflight's false all-clear), and demands the test goes red for each.
// The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const plan = "docs/DEPLOY_DAY_PLAN.md";
const moduleFile = "scripts/deploy-day-functions.mjs";
const preflight = "scripts/preflight-deploy-day.mjs";
// [name, file, exact text to find (must occur exactly once), text to put instead]
const mutants = [
  ["a parked item is forgotten (its table row is deleted)", plan, "| `15_site_brand.sql` | Database side of the client's logo and background: roles, owner hide flag, choices, builder read | migration | **IN** |\n", ""],
  ["a parked item is in the repo but the plan never names it (an older draft)", plan, "`01_outreach_inbound_and_unsubscribe.sql`", "`the outreach draft`"],
  ["a 'NOT in this deploy' loses its reason", plan, "**NOT in this deploy:** no Stripe test account or key yet; applying the tables early only adds unused schema", "**NOT in this deploy:**"],
  ["a row stops saying IN or NOT", plan, "| **IN, recommended** (tiny and additive;", "| recommended (tiny and additive;"],
  ["the plan points at a file that does not exist", plan, "`docs/AI_RECEPTIONIST_PLAN.md` section 11", "`docs/AI_RECEPTIONIST_PLAN_GONE.md` section 11"],
  ["a phase is renamed (so the order check cannot find it)", plan, "## Phase 2: the database on staging (owner approvals)", "## Phase 9: staging data (owner approvals)"],
  ["the plan no longer says Claude never clicks Approve", plan, "never clicks Approve", "may click Approve"],
  ["the plan stops saying 'never main'", plan, "(never `main`) |\n| Choose validation or explicit runtime mutation | step A: `validate_foundation`; step B: `apply_migrations`; step C: `validate_foundation` again |\n| Confirmation | step A and C: blank; step B: `APPLY-NXQ-SUPABASE-STAGING` typed by hand, no trailing space", "(any branch) |\n| Choose validation or explicit runtime mutation | step A: `validate_foundation`; step B: `apply_migrations`; step C: `validate_foundation` again |\n| Confirmation | step A and C: blank; step B: `APPLY-NXQ-SUPABASE-STAGING` typed by hand, no trailing space"],
  ["the plan's staging number is out of date", plan, "staging is through migration 300", "staging is through migration 299"],
  ["the plan's function count is wrong", plan, "**This ships ALL 45 functions**", "**This ships ALL 44 functions**"],
  ["the plan promises the public wording before the proof passes", plan, "**Only after step 4 passes** does Claude add", "Claude adds"],
  ["the template-source finding loses its advice to pin the setting", plan, "pin that setting to a reviewed tag", "leave that setting alone"],
  ["the preflight module reports an unresolvable commit as 'nothing changed' (the original bug)", moduleFile, `return { state: "unknown", commits: [], reason: \`the last functions deploy commit`, `return { state: "none", commits: [], reason: \`the last functions deploy commit`],
  ["the preflight module's second guard is removed", moduleFile, `  if (log.status !== 0) return { state: "unknown", commits: [], reason: "git could not list the commits since the last functions deploy." };\n`, ``],
  ["the preflight stops failing on unknown", preflight, `functionsState.state !== "unknown"`, `true`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-deploy-plan-control-"));
const dirs = ["docs", "scripts", "src", "supabase", "templates", ".github"];
function stage(dir) { for (const d of dirs) fs.cpSync(d, path.join(dir, d), { recursive: true, filter: (p) => !/node_modules|\/dist\//.test(p) }); fs.mkdirSync(path.join(dir, "public"), { recursive: true }); }
const run = (dir) => spawnSync("node", ["scripts/test-deploy-day-plan.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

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
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
