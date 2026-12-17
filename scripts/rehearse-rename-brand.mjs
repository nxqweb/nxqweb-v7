// Rehearsal of a brand rename on a THROWAWAY copy of the repository: nothing in the real checkout changes, nothing is pushed.
// It applies scripts/rename-brand.mjs with a made-up name, then runs the same checks CI runs (npm run test:ci-parity) inside the copy.
// Green means: on rename day, the one command plus the follow-up list is all it takes. Red lists exactly which check broke and why.
// Usage: node scripts/rehearse-rename-brand.mjs [--company "Test Brand"] [--product "Test Brand Web"] [--keep]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const value = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const company = value("--company", "Brightwave");
const product = value("--product", undefined);
const keep = args.includes("--keep");
const root = process.cwd();
const sh = (cmd, cmdArgs, cwd, opts = {}) => spawnSync(cmd, cmdArgs, { cwd, encoding: "utf8", maxBuffer: 128 * 1024 * 1024, ...opts });

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "brand-rehearse-"));
const wt = path.join(scratch, "tree");
let added = false;
let failed = 0;
try {
  const add = sh("git", ["worktree", "add", "--detach", wt, "HEAD"], root);
  if (add.status !== 0) throw new Error(`could not make the throwaway copy: ${add.stderr}`);
  added = true;
  const diff = sh("git", ["diff", "HEAD", "--binary"], root).stdout;
  if (diff.trim()) { const p = path.join(scratch, "wip.diff"); fs.writeFileSync(p, diff); if (sh("git", ["apply", p], wt).status !== 0) throw new Error("could not carry uncommitted changes into the copy"); }
  for (const f of sh("git", ["ls-files", "--others", "--exclude-standard"], root).stdout.split("\n").filter(Boolean)) {
    fs.mkdirSync(path.dirname(path.join(wt, f)), { recursive: true });
    fs.copyFileSync(path.join(root, f), path.join(wt, f));
  }
  fs.symlinkSync(path.join(root, "node_modules"), path.join(wt, "node_modules"));

  const renameArgs = ["scripts/rename-brand.mjs", "--company", company, ...(product ? ["--product", product] : []), "--apply"];
  const renamed = sh("node", renameArgs, wt);
  console.log(renamed.stdout.split("\n").slice(0, 2).join("\n"));
  if (renamed.status !== 0) throw new Error(`rename failed: ${renamed.stderr || renamed.stdout}`);

  // Same checks as CI, in the copy. The parity runner hides output, so re-run any failing command to show its FAIL lines.
  const parity = sh("node", ["scripts/run-ci-parity.mjs"], wt, { timeout: 3600000 });
  const lines = parity.stdout.split("\n");
  for (const line of lines.filter((l) => l.startsWith("FAIL"))) {
    failed += 1;
    const command = line.replace(/^FAIL\s+/, "");
    console.log(line);
    const rerun = sh("bash", ["-lc", command], wt, { timeout: 600000 });
    const detail = `${rerun.stdout}\n${rerun.stderr}`.split("\n").filter((l) => /FAIL|Error|error TS|failed/.test(l)).slice(0, 12);
    for (const d of detail) console.log(`        ${d.slice(0, 240)}`);
  }
  console.log(lines.filter((l) => /CI command/.test(l)).join("\n"));
} catch (error) {
  failed += 1;
  console.error(`FAIL  ${error.message}`);
} finally {
  if (added && !keep) { sh("git", ["worktree", "remove", "--force", wt], root); fs.rmSync(scratch, { recursive: true, force: true }); }
  else if (keep) console.log(`Kept the copy at ${wt}`);
}
console.log(failed ? `\nREHEARSAL RED: ${failed} problem(s). Fix the rename rules or the tests before rename day.` : `\nREHEARSAL GREEN: a rename to "${company}" passes every CI check.`);
process.exit(failed ? 1 : 0);
