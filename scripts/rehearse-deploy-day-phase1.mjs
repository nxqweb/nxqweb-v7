// Rehearsal of deploy-day Phase 1 (docs/DEPLOY_DAY_PLAN.md) on a THROWAWAY copy of the repository. Nothing in the real checkout is changed, nothing is pushed, nothing external is touched.
// It does exactly what Phase 1 says: promote draft 05 then draft 15 to the next free migration numbers, move their sidecar tests, apply the four parked patches in order, delete the applied patch files,
// drop the two 15_* entries from the parked-patch registry, set the preflight's pending list, then runs the checks that must be green before a push. Any red step means the plan or a test needs fixing BEFORE the day.
// Usage: node scripts/rehearse-deploy-day-phase1.mjs [--quick] [--keep]    (--quick skips the slow steps: type check, build, database harness; --keep leaves the scratch folder for inspection)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const quick = process.argv.includes("--quick");
const keep = process.argv.includes("--keep");
const root = process.cwd();
const sh = (cmd, args, cwd, opts = {}) => spawnSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
const results = [];
const step = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `\n        ${detail.split("\n").filter((l) => !l.startsWith("        PASS") && !l.startsWith("PASS")).slice(-14).join("\n        ")}` : ""}`); return ok; };

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-rehearse-"));
const wt = path.join(scratch, "tree");
let added = false;
try {
  const add = sh("git", ["worktree", "add", "--detach", wt, "HEAD"], root);
  if (!step("a throwaway copy of the current commit was created", add.status === 0, add.stderr)) throw new Error("no worktree");
  added = true;
  // carry over uncommitted work so the rehearsal tests what will actually be pushed
  const diff = sh("git", ["diff", "HEAD", "--binary"], root).stdout;
  if (diff.trim()) { const p = path.join(scratch, "wip.diff"); fs.writeFileSync(p, diff); step("uncommitted changes were carried into the copy", sh("git", ["apply", p], wt).status === 0); }
  for (const f of sh("git", ["ls-files", "--others", "--exclude-standard"], root).stdout.split("\n").filter(Boolean)) { fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true }); fs.copyFileSync(path.join(root, f), path.join(wt, f)); }
  fs.symlinkSync(path.join(root, "node_modules"), path.join(wt, "node_modules"));

  // 2. promote the drafts (05 first, then 15), next free numbers
  const migDir = path.join(wt, "supabase/migrations");
  let next = Math.max(...fs.readdirSync(migDir).map((f) => Number(f.slice(0, 3))).filter(Number.isFinite)) + 1;
  const promoted = [];
  for (const [draft, name] of [["05_ten_run_check_follows_strict_count", "ten_run_check_follows_strict_count"], ["15_site_brand", "site_brand"]]) {
    const file = `${next}_${name}.sql`;
    fs.renameSync(path.join(wt, `docs/drafts/migrations/${draft}.sql`), path.join(migDir, file));
    fs.renameSync(path.join(wt, `docs/drafts/migrations/${draft}.test.sql`), path.join(wt, `scripts/sql/local-full-schema/regression/${next}_${name}.test.sql`));
    promoted.push(file); next += 1;
  }
  step(`drafts promoted to ${promoted.join(" + ")}`, promoted.length === 2);

  // 3. patches in order
  const patches = ["docs/drafts/patches/15_builder_brand.patch", "docs/drafts/function-patches/build-business-website.static-seo.patch", "docs/drafts/function-patches/prepare-build-plan.page-order.patch", "docs/drafts/patches/15_portal_brand.patch"];
  for (const p of patches) { const r = sh("git", ["apply", p], wt); step(`patch applies: ${path.basename(p)}`, r.status === 0, r.stderr); fs.rmSync(path.join(wt, p), { force: true }); }

  // 4. registry entries and preflight constants
  const reg = path.join(wt, "scripts/test-parked-patches.mjs");
  fs.writeFileSync(reg, fs.readFileSync(reg, "utf8").replace(/^  \{ patch: "15_[^\n]*\n/gm, ""));
  const pre = path.join(wt, "scripts/preflight-deploy-day.mjs");
  fs.writeFileSync(pre, fs.readFileSync(pre, "utf8").replace(/const expectedPendingMigrations = \[[^\]]*\];/, `const expectedPendingMigrations = ${JSON.stringify(promoted)};`));

  // 5. the checks
  const run = (name, cmd, args) => { const r = sh(cmd, args, wt); step(name, r.status === 0, `${r.stdout}\n${r.stderr}`); return r; };
  run("migration integrity", "node", ["scripts/check-migration-integrity.mjs"]);
  run("store and site tests (every offline test, including the four that read parked or adopted files)", "node", ["scripts/run-store-tests.mjs"]);
  run("lint", "npx", ["eslint", "--quiet", "."]);
  if (!quick) {
    run("type check and production build", "npm", ["run", "build"]);
    const h = sh("node", ["scripts/test-local-full-schema.mjs"], wt, { env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" } });
    step("local database harness (all migrations plus the regression tests)", h.status === 0, `${h.stdout}\n${h.stderr}`);
    const m = /(\d+)\/(\d+)/.exec(h.stdout.split("\n").reverse().find((l) => /\d+\/\d+/.test(l)) || ""); if (m) console.log(`INFO  harness result: ${m[0]}`);
  }
  const ci = sh("npm", ["run", "test:ci-parity"], wt);
  step("CI parity (the exact commands GitHub CI runs)", ci.status === 0, `${ci.stdout}\n${ci.stderr}`);
  const pf = sh("node", ["scripts/preflight-deploy-day.mjs"], wt);
  const onlyDirty = pf.status === 0 || (pf.stdout.split("\n").filter((l) => l.startsWith("FAIL")).every((l) => /clean|dirty|working tree|safe branch|tip on GitHub/i.test(l)));
  step("preflight lists exactly the promoted migrations (only the copy's own artefacts are allowed: dirty tree, detached branch, no network to origin)", onlyDirty, pf.stdout);
} catch (e) { if (e.message !== "no worktree") step("rehearsal ran to the end", false, String(e.stack || e)); }
finally {
  if (!keep) { if (added) sh("git", ["worktree", "remove", "--force", wt], root); sh("git", ["worktree", "prune"], root); fs.rmSync(scratch, { recursive: true, force: true }); } else console.log(`INFO  scratch kept at ${wt}`);
}
const bad = results.filter((r) => !r.ok);
console.log(bad.length ? `\nREHEARSAL RED: ${bad.length} step(s) failed. Fix the plan or the tests before deploy day.` : `\nREHEARSAL GREEN: ${results.length} steps passed. Phase 1 works as written (nothing was changed in the real checkout).`);
process.exit(bad.length ? 1 : 0);
