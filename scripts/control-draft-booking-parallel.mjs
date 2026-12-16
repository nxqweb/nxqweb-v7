// CONTROL RUN for docs/drafts/migrations/28_booking_parallel_slots.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 28 at a time, runs the full-schema test, and demands that draft 28's own test goes red. The file is always restored afterwards. NEVER interrupt it (it edits the file it tests).
// After promotion (draft 28 becomes a real migration) point `file` and `testOk` at the migration and its regression test, like scripts/control-members-gate.mjs.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "docs/drafts/migrations/28_booking_parallel_slots.sql";
const original = fs.readFileSync(file, "utf8");
const mutants = [
  ["confirming only ever tries the first place", `(case when p_staff_profile_id is null and req.staff_profile_id is null then ws.parallel_slots else 1 end)`, `1`],
  ["every place is the same calendar (lane 2 is lane 1)", `case when p_lane <= 1 then p_workspace else md5(p_workspace::text || ':lane:' || p_lane::text)::uuid end`, `p_workspace`],
  ["a named person's appointment goes to a shared place", `else res end,\n              req.requested_start_at`, `else public.nxq_booking_lane(ws.id, lane) end,\n              req.requested_start_at`],
  ["the free-times list treats a time as free only with no place free (inverted to always full at 1)", `) < u.lanes`, `) < 1`],
  ["the free-times list never hides a time", `) < u.lanes`, `) <= u.lanes`],
  ["the request form refuses as soon as one place is taken", `) >= workspace.parallel_slots`, `) >= 1`],
  ["the request form never refuses", `) >= workspace.parallel_slots`, `) > workspace.parallel_slots`],
  ["the busy list for one place disappears", `where w.parallel_slots = 1 and w.public_slug`, `where w.parallel_slots = 2 and w.public_slug`],
  ["the busy list shows ranges where only one place is taken", `>= (select max(n) from r)`, `>= 1`],
  ["lowering the number ignores upcoming appointments", `and a.resource_id in (select public.nxq_booking_lane(ws.id, g) from generate_series(p_slots + 1, 20) g)`, `and false`],
  ["the number can be set above the limit", `p_slots > 20 then raise exception`, `p_slots > 99 then raise exception`],
  ["setting the number changes every business", `where id = ws.id;\n  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);`, `where true;\n  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);`],
  ["the lane helper is open to clients", `revoke all on function public.nxq_booking_lane(uuid, integer) from public, anon, authenticated;`, ``],
  ["visitors can set the number", `revoke all on function public.set_my_booking_parallel_slots(integer) from public, anon;`, ``],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS draft 28_booking_parallel_slots\.sql passes its sidecar test/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched draft: its test is green" : "FAIL  untouched draft: its test is not green");
  if (!testOk(baseOut)) bad += 1;
  const only = process.argv.slice(2);
  for (const [name, from, to] of mutants.filter(([n]) => !only.length || only.some((o) => n.includes(o)))) {
    const count = original.split(from).length - 1;
    if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); continue; }
    fs.writeFileSync(file, original.replace(from, () => to));
    const res = runAll();
    const out = `${res.stdout}${res.stderr}`;
    if (testOk(out)) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
  }
} finally {
  fs.writeFileSync(file, original);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${process.argv.length > 2 ? "selected" : mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
