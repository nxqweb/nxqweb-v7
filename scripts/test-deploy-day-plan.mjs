// Offline test: the deploy day plan (docs/DEPLOY_DAY_PLAN.md) cannot go stale, 2026-12-03.
// The plan is only useful if it names EVERYTHING that is parked and says, for each piece, whether it goes live that day or why not. This test reads what is actually parked (drafts, patches,
// draft functions) and what the scripts believe about staging, and fails when the plan forgets an item, points at a file that does not exist, or disagrees with the preflight script.
// It also pins the safety rules the plan must keep saying (gated steps, the typed phrase, never main) and checks the preflight cannot report a false "nothing changed".
import fs from "node:fs";
import { functionsChangedSince } from "./deploy-day-functions.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const plan = fs.readFileSync("docs/DEPLOY_DAY_PLAN.md", "utf8");
const day2 = plan.slice(0, plan.indexOf("# Deploy day 1 plan"));
const lines = day2.split("\n");

// ---- structure ----
check("the plan starts with deploy day 2 and keeps deploy day 1 below it as the record", plan.startsWith("# Deploy day 2 plan") && plan.includes("# Deploy day 1 plan (written 2026-11-24): DONE, kept for the record") && /Phase 1 in this deploy day|Phase 1: Claude prepares/.test(plan));
const phases = ["Decisions to make first", "Phase 1: Claude prepares", "Phase 2: the database", "Phase 3: the functions", "Phase 4: the staging dispatcher", "Phase 5: the site deploy", "Phase 6: proof", "Phase 7: smoke test", "If something looks wrong", "Stop conditions", "Known unknowns", "After deploy day"];
// match the real headings (lines starting with ##), because several of these names are also mentioned earlier in the text
const headingPos = (name) => { const i = lines.findIndex((l) => l.startsWith("## ") && l.includes(name)); return i < 0 ? -1 : i; };
const at = phases.map(headingPos);
check("all the phases are real headings, in order", at.every((i) => i > 0) && at.every((v, i) => i === 0 || v > at[i - 1]), JSON.stringify(at));
check("the plan says plainly that nothing in it has been done", /NOTHING in this plan has been done/.test(day2));

// ---- everything parked is named, with an IN or NOT-IN decision ----
const list = (dir, test) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(test) : []);
const parked = [
  ...list("docs/drafts/migrations", (f) => /\.sql$/.test(f) && !/\.test\.sql$/.test(f)).map((f) => ["migration draft", f]),
  ...list("docs/drafts/patches", (f) => /\.patch$/.test(f)).map((f) => ["patch", f]),
  ...list("docs/drafts/function-patches", (f) => /\.patch$/.test(f)).map((f) => ["function or workflow patch", f]),
  ...list("docs/drafts/functions", (f) => fs.statSync(`docs/drafts/functions/${f}`).isDirectory()).map((f) => ["draft function", f]),
];
const rowFor = (name) => lines.find((l) => l.startsWith("|") && l.includes(name));
const missing = parked.filter(([, name]) => !rowFor(name) && !day2.includes(name));
check(`every parked item is named in the plan (${parked.length} found: ${parked.map(([, n]) => n).join(", ").slice(0, 160)}...)`, missing.length === 0, `forgotten: ${missing.map(([k, n]) => `${k} ${n}`).join(", ")}`);
const undecided = parked.filter(([, name]) => { const row = rowFor(name); return !row || !(/\*\*IN/.test(row) || /\*\*NOT in this deploy/.test(row)); });
check("every parked item's row says **IN** or **NOT in this deploy** (and a NOT always gives its reason)", undecided.length === 0 && lines.filter((l) => /\*\*NOT in this deploy:\*\*/.test(l)).every((l) => /\*\*NOT in this deploy:\*\*\s+\S.{15,}/.test(l)), `undecided: ${undecided.map(([, n]) => n).join(", ")}`);
check("the older draft folders (waitlist, ui) and the production scheduler are accounted for too", ["docs/drafts/waitlist/", "docs/drafts/ui/", "PRODUCTION_SCHEDULER_PLAN"].every((n) => day2.includes(n)));

// ---- every file the plan points at exists ----
const refs = [...day2.matchAll(/`((?:docs|scripts|src|supabase|templates|\.github)\/[A-Za-z0-9_./-]+?)`/g)].map((m) => m[1]).filter((p) => !/[<>*]/.test(p) && !p.endsWith("/") ? true : !p.includes("<") && !p.includes("*"));
// Phase 1 applies the four parked patches and Phase 4 the dispatcher patch, and each deletes its patch file, so once that has happened the plan may still name them (it is a record of the day). Only these five may be absent.
const consumedByPhase1 = new Set(["docs/drafts/function-patches/dispatcher-add-missing-lanes.patch", "docs/drafts/patches/15_builder_brand.patch", "docs/drafts/patches/15_portal_brand.patch", "docs/drafts/function-patches/build-business-website.static-seo.patch", "docs/drafts/function-patches/prepare-build-plan.page-order.patch"]);
const dead = [...new Set(refs)].filter((p) => !p.includes("...") && !fs.existsSync(p.replace(/\/$/, "")) && !consumedByPhase1.has(p));
check(`every file the plan points at exists (${new Set(refs).size} checked)`, dead.length === 0, dead.join(", "));

// ---- the plan agrees with the scripts ----
const preflight = fs.readFileSync("scripts/preflight-deploy-day.mjs", "utf8");
const applied = Number(/const lastAppliedMigration = (\d+);/.exec(preflight)?.[1]);
check("the plan's 'staging is through migration N' matches the preflight script's lastAppliedMigration", /staging is through migration (\d+)/.test(day2) && Number(/staging is through migration (\d+)/.exec(day2)[1]) === applied, `plan ${/staging is through migration (\d+)/.exec(day2)?.[1]} vs script ${applied}`);
check("the plan's function count matches the manifest (the deploy ships ALL of them)", (() => { const n = (fs.readFileSync("scripts/edge-function-manifest.mjs", "utf8").match(/^\s*entry\(/gm) || []).length; return new RegExp(`ALL ${n} functions`).test(day2) && n >= 40; })());
check("the template-source finding is in the plan with the real variable name and the real reason (main has no template)", /NXQ_AUTOMATION_SOURCE_REF/.test(day2) && /no `templates\/business-v1` at all/.test(day2) && /pin that setting to a reviewed tag/.test(day2) && /NXQ_AUTOMATION_SOURCE_REF/.test(fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8")));

// ---- the safety rules the plan must keep saying ----
check("every gated step keeps its rules: the typed phrase, the owner's own Approve click, never main, and Claude never works around a refusal", /APPLY-NXQ-SUPABASE-STAGING/.test(day2) && /never clicks Approve/.test(day2) && /never `main`/.test(day2) && /never works around a refusal/.test(day2));
check("the three guarded actions are named exactly as the workflow offers them", ["validate_foundation", "apply_migrations", "deploy_functions"].every((a) => day2.includes(a) && fs.readFileSync(".github/workflows/manual-supabase-stage.yml", "utf8").includes(`- ${a}`)));
check("the plan says where credits are and are not spent, and that the proof never uses a real client", /0 Netlify credits/.test(day2) && /15/.test(day2) && /Never a real client/.test(day2) && /QA-only clients are refused/.test(day2));
check("a promise is only added to the public wording after the proof passes", /Only after step 4 passes/.test(day2) && /nothing is promised until it is live/.test(day2));
check("every step that costs money, deploys or changes Supabase is marked with who does it (owner approves; Claude reads the log)", /Claude reads the log/.test(day2) && /The owner clicks Review deployments/.test(day2));

// ---- the preflight can no longer report a false "nothing changed" ----
const fake = (map) => (cmd, args) => map(args.join(" "));
check("an unresolvable last-deploy commit is reported as UNKNOWN, never as 'nothing changed' (the shallow-clone bug)", (() => { const r = functionsChangedSince("deadbeef", fake((a) => (a.startsWith("cat-file") ? { status: 128, stdout: "" } : { status: 128, stdout: "" }))); return r.state === "unknown" && /shallow/.test(r.reason) && /--unshallow/.test(r.reason); })());
check("a failing git log is also UNKNOWN (its empty output must not be read as 'nothing changed')", functionsChangedSince("abc", fake((a) => (a.startsWith("cat-file") ? { status: 0, stdout: "" } : { status: 128, stdout: "" }))).state === "unknown");
check("the three honest answers: none, changed (with the commits listed), unknown", (() => { const none = functionsChangedSince("abc", fake((a) => ({ status: 0, stdout: "" }))); const changed = functionsChangedSince("abc", fake((a) => ({ status: 0, stdout: a.startsWith("log") ? "7eae348 a\n0bab073 b\n" : "" }))); return none.state === "none" && changed.state === "changed" && changed.commits.length === 2; })());
check("the plan names the repeatable rehearsal script, the script exists, and the plan no longer claims 'no older test needs editing' as fact", /rehearse-deploy-day-phase1\.mjs/.test(day2) && fs.existsSync("scripts/rehearse-deploy-day-phase1.mjs") && /was WRONG/.test(day2) && !/Verified on 2026-12-02: no older test needs editing/.test(day2));
check("the plan expects harness 69/69 after the promotions (not the older 71)", /69\/69/.test(day2) && !/71\/71/.test(day2));
check("the preflight uses it and FAILS on unknown (the old inline version is gone)", /functionsChangedSince\(lastFunctionsDeploy, run\)/.test(preflight) && /functionsState\.state !== "unknown"/.test(preflight) && !/const changed = run\("git", \["log"/.test(preflight));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll deploy day plan checks passed (offline).");
process.exit(failures ? 1 : 0);
