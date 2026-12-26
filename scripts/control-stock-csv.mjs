// CONTROL RUN for scripts/test-stock-csv.mjs (2026-12-09). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const FILE = "supabase/functions/_shared/stock-csv.mjs";
const mutants = [
  ["the header is not checked", "if (head.join() !== HEADER.join())", "if (false)"],
  ["a file with a bad row is partly imported", "return errors.length ? { ok: false, errors } : { ok: true, rows };", "return rows.length ? { ok: true, rows } : { ok: false, errors };"],
  ["a leading = is allowed (spreadsheet formula)", "const FORMULA = /^[=+\\-@\\t\\r]/;", "const FORMULA = /^[+\\-@\\t\\r]/;"],
  ["markup is allowed", "const MARKUP = /[<>]/;", "const MARKUP = /$^/;"],
  ["hidden characters are allowed", "|| CONTROL.test(value)", ""],
  ["duplicates are accepted", "if (seen.has(key)) bad(", "if (false) bad("],
  ["duplicates ignore case no more", "const key = `${sku.toLowerCase()}", "const key = `${sku}"],
  ["decimals and negatives are accepted as quantities", "/^\\d{1,7}$/", "/^-?\\d+(\\.\\d+)?$/"],
  ["huge quantities are accepted", "if (n > LIMITS.quantity)", "if (false)"],
  ["the row limit is gone", "if (body.length > LIMITS.rows)", "if (false)"],
  ["the size limit is gone", "> LIMITS.bytes", "> Infinity"],
  ["the error list is unlimited", "if (errors.length < LIMITS.errors)", "if (true)"],
  ["a spot with no label at all is accepted", 'if (okPub && okPriv && !publicLabel && !privateLabel) bad(', "if (false) bad("],
  ["a blank threshold is an error", 'if (value === "" && blankIs !== undefined) return blankIs;', ""],
  ["doubled quotes are lost", "{ cell += '\"'; i += 1; }", "{ i += 1; }"],
  ["an unclosed quote is accepted", "if (quoted) return { error:", "if (false) return { error:"],
  ["rows with the wrong number of values are accepted", "if (cells.length !== HEADER.length)", "if (false)"],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "control-stock-csv-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, path.dirname(FILE)), { recursive: true });
  let text = fs.readFileSync(FILE, "utf8");
  if (mutant) { if (!text.includes(mutant[1])) { console.log(`SETUP ERROR  the text to break is not in the file: ${mutant[0]}`); process.exit(2); } text = text.replace(mutant[1], mutant[2]); }
  fs.writeFileSync(path.join(dir, FILE), text);
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-stock-csv.mjs")], { env: { ...process.env, SCSV_ROOT: dir }, encoding: "utf8" });
let bad = 0;
const base = run(stage("clean", null));
if (base.status !== 0) { bad += 1; console.log("FAIL  the untouched copy is not green\n" + base.stdout); } else console.log("PASS  the untouched copy is green");
for (const m of mutants) {
  const r = run(stage(m[0].replace(/\W+/g, "-").slice(0, 40), m));
  if (r.status === 0) { bad += 1; console.log(`FAIL  the test stayed green when: ${m[0]}`); } else console.log(`PASS  the test goes red when: ${m[0]}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.log(`\n${bad} control(s) failed.`); process.exit(1); }
console.log("\nAll controls behaved: every planted bug was caught.");
