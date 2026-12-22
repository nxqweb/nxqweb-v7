// One command for the morning of a deploy (`npm run preflight`). Read-only: it edits nothing, deploys nothing and contacts nothing except `git ls-remote`.
//   1. the branch tip on GitHub equals this checkout, and the working tree is clean
//   2. the pending migrations are exactly the ones the owner expects (anything else stops the deploy and needs a decision)
//   3. which Edge functions changed since the last functions deploy (so you know whether deploy_functions is needed)
//   4. a production-style rehearsal: build the site against a MOCKED Supabase, serve it with Netlify's real security headers, and open ~36 pages (needs Playwright
//      and Chromium, present in the cloud container; skipped with a notice elsewhere)
// It does NOT replace `npm run test:ci-parity` (the exact CI commands); run both before publishing.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { functionsChangedSince } from "./deploy-day-functions.mjs";

// Update these two lines when the plan changes (they are checked against the files on disk).
const expectedPendingMigrations = ["326_shield_overview.sql"]; // 2026-12-22 (UTC): draft 40 promoted to 326 (owner chose Option A on the decision card), not applied. Earlier, 2026-12-22 (UTC): 325 applied in run #352, so nothing is pending. Earlier, 2026-12-21: draft 42 promoted to 325 (owner chose Option A on the decision card), not applied. Earlier, 2026-12-21: 324 applied in run #350, so nothing is pending. Earlier, 2026-12-21: draft 41 promoted to 324 (owner chose Option A on the decision card), not applied. Earlier, 2026-12-21: 323 applied in run #348, so nothing is pending. Earlier, 2026-12-21: draft 36 promoted to 323 (owner chose Option A on the decision card), not applied. Earlier, 2026-12-21: 322 applied in run #346, so nothing is pending. Earlier, 2026-12-21: draft 37 promoted to 322 (owner chose Option A in chat), not applied. Earlier, 2026-12-21: 321 applied in run #343, so nothing is pending. Earlier, 2026-12-21: draft 35 promoted to 321 (owner chose Option A on the decision card), not applied. Earlier, 2026-12-21: 320 applied in run #341, so nothing is pending. Earlier, 2026-12-21: draft 34 promoted to 320 (owner chose Option A for D1 in chat), not applied. Earlier, 2026-12-21: 319 applied in run #339, so nothing is pending. Earlier, 2026-12-17: draft 32 promoted to 319 (owner approved in chat), not applied. Earlier, 2026-12-17: 318 applied in run #337, so nothing is pending. Earlier, 2026-12-17: draft 31 promoted to 318 (owner approved in chat), not applied. Earlier, 2026-12-17: 317 applied in run #335, so nothing is pending. Earlier, 2026-12-17: draft 30 promoted to 317 (owner approved in chat), not applied. Earlier, 2026-12-17: 316 applied in run #333, so nothing is pending. Earlier, 2026-12-17: draft 29 promoted to 316 (owner approved in chat). Earlier, 2026-12-17: 315 applied in run #331. Earlier, 2026-12-16: draft 28 promoted to 315 (owner approved in chat). Earlier, 2026-12-16: 314 applied in run #329; staging is up to date through 314.
const lastAppliedMigration = 325; // 2026-12-22 (UTC): 325 applied in run #352 (log read: "Applying migration 325_store_card_payments.sql...", no error), dry run validated first by read-only run #351 (listed exactly 325); read-back through the read-only Supabase connector: last version 325, all 20 functions identical to a local build of the migration (same fingerprint), the store_card_* functions not executable by visitors or signed-in users, both new tables have row security on and no visitor or signed-in access, the card order guard is on, no card orders exist. Earlier, 2026-12-21: 324 applied in run #350 (log read: "Applying migration 324_store_categories_on_storefront.sql...", no error), dry run validated first by read-only run #349 (listed exactly 324); read-back through the read-only Supabase connector: last version 324, the store function is identical to the migration text (same fingerprint as a local build), still open to visitors and signed-in shoppers. Earlier, 2026-12-21: 323 applied in run #348 (log read: "Applying migration 323_public_form_visitor_limits.sql...", no error), dry run validated first by read-only run #347 (listed exactly 323); read-back through the read-only Supabase connector: last version 323, the visitor limit is active on booking requests, store orders and store requests, the 3 new tables have row security on and are not readable by visitors or signed-in users, the only function open to visitors is public_form_guard_status, passes are not required, and one public call to it answered visitor_address_seen true. Earlier, 2026-12-21: 322 applied in run #346 (log read: "Applying migration 322_quiet_dispatchers_and_denied_claims.sql...", no error), dry run validated first by read-only run #345 (listed exactly 322; run #344 was cancelled while it waited for a GitHub runner); read-back through the read-only Supabase connector: last version 322, every-minute cron jobs 10 -> 6, maintenance/domain/SEO/privacy lanes every 5 minutes, the three readiness evaluators hourly, the stuck change-classifier job now backed off with a plain billing-guard reason, the 3 new functions present and not executable by signed-in users. Earlier, 2026-12-21: 321 applied in run #343 (log read: "Applying migration 321_setup_draft_and_plan_lock.sql...", no error), dry run validated first by read-only run #342 (listed exactly 321); read-back through the read-only Supabase connector: last version 321, client_setup_drafts exists with row security on and is not readable by anon or authenticated, both draft functions executable by signed-in clients only, the plan check is present in the setup submit. Earlier, 2026-12-21: 320 applied in run #341 (log read: "Applying migration 320_ops_history_retention_and_index.sql...", no error), dry run validated first by read-only run #340 (listed exactly 320); read-back through the read-only Supabase connector: last version 320, the partial index exists and the watchdog query plan uses it (index-only scan), cron job nxq-ops-history-retention active at 23 10 * * *, the prune function is security definer and not executable by anon or authenticated; watchdog cron runs went from about 8.0 s to about 0.2 s on average. Earlier, 2026-12-21: 319 applied in run #339 (log read: "Applying migration 319_booking_pick_a_person.sql...", no error), dry run validated first by read-only run #338 (listed exactly 319); read-back through the read-only Supabase connector: last version 319, all 3 functions present, the 2 public ones open to visitors, the busy helper not. Earlier, 2026-12-17: 318 applied in run #337 (log read: "Applying migration 318_manage_my_booking.sql...", no error), dry run validated first by read-only run #336 (listed exactly 318). Earlier, 2026-12-17: 317 applied in run #335 (log read: "Applying migration 317_booking_staff_list.sql...", no error), dry run validated first by read-only run #334 (listed exactly 317). Earlier, 2026-12-17: 316 applied in run #333 (log read: "Applying migration 316_booking_pending_requests_count.sql...", no error), dry run validated first by read-only run #332; owner read-back: limit rule 1 to 200, load helper present, setter says 200, no bad numbers. Earlier, 2026-12-17: 315 applied in run #331 (log read: "Applying migration 315_booking_parallel_slots.sql...", no error), dry run validated first by read-only run #330; owner read-back 1,0,3,4 (column present, no business changed, 3 new and 4 replaced functions). Earlier, 2026-12-16: 314 applied in run #329 (log read: "Applying migration 314_members_product_gate.sql...", no error), dry run validated first by read-only run #328. Earlier, 2026-12-16: 312 and 313 applied in run #327 (log read: "Applying migration 312_client_products_and_booking_gate.sql..." and "Applying migration 313_tier_ladder_fix.sql...", no error), dry run validated first by read-only run #326. Earlier: 2026-12-14: 311 applied in run #324 (log read: one "Applying migration 311_booking_no_double_booking_finish.sql..." line, no error), dry run validated first by read-only run #323. Earlier, 2026-12-12: 310 applied in run #322 (log read: one "Applying migration 310_shop_places_setup.sql..." line, no error), dry run validated first by read-only run #321. Earlier, 2026-12-11: 306, 307, 308, 309 applied in run #319 (log read: one "Applying migration ..." line each, btree_gist already existed, no error). Earlier, 2026-12-07: 304 and 305 applied in run #315 (log read: "Applying migration 304_maintenance_off_client_allowance.sql..." and "Applying migration 305_uptime_check_default_60_minutes.sql...", no error). Earlier: 303 applied in run #309 (2026-12-04).
const lastFunctionsDeploy = "95746a83"; // run #325 (2026-12-14, owner-approved deploy_functions: all 45 deployed from this commit; only build-business-website and prepare-build-plan changed; log read). Before it: run #316, 30a90494.

let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const run = (cmd, args, options = {}) => spawnSync(cmd, args, { encoding: "utf8", ...options });

// 1. git
const branch = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
const head = run("git", ["rev-parse", "HEAD"]).stdout.trim();
const remote = run("git", ["ls-remote", "origin", `refs/heads/${branch}`]).stdout.split("\t")[0].trim();
ok(`on a safe branch (${branch}), never main`, branch !== "main" && /^safe\//.test(branch));
ok("the tip on GitHub equals this checkout", Boolean(remote) && remote === head, `local ${head.slice(0, 8)} vs origin ${remote ? remote.slice(0, 8) : "(unreachable)"}`);
ok("the working tree is clean", run("git", ["status", "--porcelain"]).stdout.trim() === "");

// 2. migrations
const files = fs.readdirSync("supabase/migrations").filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
const pending = files.filter((f) => Number(f.slice(0, 3)) > lastAppliedMigration);
ok(`pending migrations are exactly what the owner expects (${expectedPendingMigrations.length ? expectedPendingMigrations.map((f) => f.slice(0, 3)).join(" + ") : `none: staging is up to date through ${lastAppliedMigration}`})`, JSON.stringify(pending) === JSON.stringify(expectedPendingMigrations), `found: ${pending.join(", ") || "none"}`);

// 3. functions (three answers: none, changed, or UNKNOWN; unknown is a failure, never a silent "nothing changed": see scripts/deploy-day-functions.mjs)
const functionsState = functionsChangedSince(lastFunctionsDeploy, run);
ok("it can tell whether any Edge function changed since the last functions deploy", functionsState.state !== "unknown", functionsState.reason);
if (functionsState.state === "changed") console.log(`INFO  ${functionsState.commits.length} commit(s) touched supabase/functions since the last functions deploy (${lastFunctionsDeploy}), so deploy_functions IS needed unless every change is an unused helper (read the list):\n        ${functionsState.commits.map((l) => l.slice(0, 100)).join("\n        ")}`);
if (functionsState.state === "none") console.log("INFO  no Edge function changed since the last functions deploy, so deploy_functions can be skipped");

// 4. production-style rehearsal
const pw = process.env.PW_FROM || "/node-tools/node_modules/";
let hasPlaywright = true;
try { createRequire(pw)("playwright"); } catch { hasPlaywright = false; }
if (!hasPlaywright) {
  console.log("SKIP  production rehearsal (Playwright not found; set PW_FROM=<folder containing node_modules/playwright>/)");
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-rehearsal-"));
  const build = run("npx", ["vite", "build", "--outDir", dir, "--emptyOutDir"], { env: { ...process.env, VITE_SUPABASE_URL: "https://mock.supabase.co", VITE_SUPABASE_ANON_KEY: "mock-anon-key" } });
  ok("a production build of the site succeeds", build.status === 0, (build.stderr || build.stdout || "").slice(-200));
  if (build.status === 0) {
    const port = 5390 + Math.floor(Math.random() * 9);
    const server = spawn("node", ["scripts/manual/serve-dist.mjs", dir, String(port)], { stdio: "ignore", detached: true });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const result = run("node", ["scripts/manual/prod-rehearsal.mjs"], { env: { ...process.env, BASE_URL: `http://127.0.0.1:${port}`, PW_FROM: pw }, timeout: 600000 });
    try { process.kill(-server.pid); } catch { /* already stopped */ }
    const lines = (result.stdout || "").trim().split("\n");
    ok("every rehearsed page loads cleanly under Netlify's real security headers", result.status === 0, lines.filter((l) => l.startsWith("FAIL")).slice(0, 3).join(" | ") || lines.slice(-1)[0]);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} preflight check(s) failed. Do not publish yet.` : "\nPreflight passed. Now run `npm run test:ci-parity`, then follow docs/OCT22_DEPLOY_DAY_CHECKLIST.md.");
process.exit(failures ? 1 : 0);
