// Offline test: every check script is actually run by GitHub CI (2026-12-15).
// On 2026-12-15, 64 test/validate/audit scripts existed that no CI step ran, and 8 of them had gone red without anyone noticing. This test follows
// what CI runs (the workflow files, the npm scripts they call, npm scripts those call, scripts/run-store-tests.mjs and any script those scripts start)
// and fails when a scripts/test-*.mjs, validate-*.mjs or audit-*.mjs file is not reached. A script that cannot run in CI goes in `notInCi` with its reason.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const notInCi = new Map([
  ["test-local-full-schema.mjs", "needs a local PostgreSQL server; run it by hand before promoting or changing a migration"],
  ["test-receptionist-call-local.mjs", "needs a local PostgreSQL server; run it by hand after changing the receptionist, its database draft or the connected calendars"],
  ["test-backup-restore-local.mjs", "needs the local PostgreSQL database that test-local-full-schema leaves behind; run it by hand after changing the backup"],
]);

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8")).scripts || {};
const workflows = fs.readdirSync(".github/workflows").filter((f) => /\.ya?ml$/.test(f)).map((f) => fs.readFileSync(`.github/workflows/${f}`, "utf8")).join("\n");
const store = fs.readFileSync("scripts/run-store-tests.mjs", "utf8");
const covered = new Set();
const seenNpm = new Set();
const storeCode = store.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
const storeNames = () => [...storeCode.matchAll(/"((?:test|validate|audit)-[\w-]+)"/g)].map((m) => `${m[1]}.mjs`);
function visitCommand(cmd) {
  for (const m of cmd.matchAll(/scripts\/([\w.-]+\.mjs)/g)) covered.add(m[1]);
  for (const m of cmd.matchAll(/npm run ([\w:.-]+)/g)) visitNpm(m[1]);
}
function visitNpm(key) {
  if (seenNpm.has(key) || !pkg[key]) return;
  seenNpm.add(key);
  visitCommand(pkg[key]);
}
visitCommand(workflows);
const storeRunByCi = covered.has("run-store-tests.mjs");
check("CI runs scripts/run-store-tests.mjs (the list most checks live in)", storeRunByCi);
if (storeRunByCi) storeNames().forEach((n) => covered.add(n));
// Scripts that a covered script starts or imports by name are covered too.
let grew = true;
while (grew) {
  grew = false;
  for (const file of [...covered]) {
    if (!fs.existsSync(`scripts/${file}`)) continue;
    // comments do not run anything: only code that names a script counts
    const text = fs.readFileSync(`scripts/${file}`, "utf8").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    for (const m of text.matchAll(/scripts\/((?:test|validate|audit)-[\w-]+\.mjs)|["'`]\.?\/?((?:test|validate|audit)-[\w-]+)\.mjs/g)) {
      const name = m[1] || `${m[2]}.mjs`;
      if (!covered.has(name)) { covered.add(name); grew = true; }
    }
  }
}

const all = fs.readdirSync("scripts").filter((f) => /^(test|validate|audit)-[\w-]+\.mjs$/.test(f));
const missing = all.filter((f) => !covered.has(f) && !notInCi.has(f));
check(`every check script is run by CI (${all.length} scripts, ${all.length - missing.length - notInCi.size} reached)`, missing.length === 0, `not run by CI: ${missing.join(", ")} (add each to scripts/run-store-tests.mjs, or to notInCi here with a reason)`);
const listed = storeNames();
const ghost = listed.filter((n) => !fs.existsSync(`scripts/${n}`));
check("every name in run-store-tests points at a real file", ghost.length === 0, ghost.join(", "));
check("every exception has a real file and a reason", [...notInCi].every(([f, why]) => fs.existsSync(`scripts/${f}`) && why.length > 20));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll CI coverage checks passed (offline).");
process.exit(failures ? 1 : 0);
