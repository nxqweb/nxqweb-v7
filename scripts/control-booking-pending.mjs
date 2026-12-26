// CONTROL RUN for scripts/sql/local-full-schema/regression/316_booking_pending_requests_count.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in migration 316 at a time, runs the full-schema test, and demands that the draft's own test goes red (or the draft stops applying). The file is always restored afterwards. NEVER interrupt it.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/316_booking_pending_requests_count.sql";
const original = fs.readFileSync(file, "utf8");
const mutants = [
  ["open requests are ignored", `q.status in ('requested', 'needs_review')`, `q.status in ('zzz')`],
  ["declined requests still hold a place", `q.status in ('requested', 'needs_review')`, `q.status in ('requested', 'needs_review', 'declined')`],
  ["a request that was ever confirmed still counts as open (a confirmed one is counted twice, a cancelled one holds the time)", `where not exists (select 1 from public.booking_confirmed_appointments a2 where a2.request_id = q.id)\n      and tstzrange`, `where tstzrange`],
  ["confirmed appointments are ignored", `on a.workspace_id = w.id and a.status = 'confirmed'\n      and a.resource_id in`, `on a.workspace_id = w.id and a.status = 'zzz'\n      and a.resource_id in`],
  ["the load is a plain total, not the busiest moment", `select coalesce(max(x.c), 0)::integer from (select (select count(*) from items i where i.r @> pts.t) as c from pts) x`, `select (select count(*) from items)::integer`],
  ["the request form never refuses", `>= workspace.parallel_slots\n  then raise exception`, `> workspace.parallel_slots + 1000\n  then raise exception`],
  ["the free-times list never hides a time", `u.dur + u.ba)) < u.lanes`, `u.dur + u.ba)) < 100000`],
  ["the free-times list hides a time after only one use", `u.dur + u.ba)) < u.lanes`, `u.dur + u.ba)) < 1`],
  ["the setter still stops at 20", `p_slots > 200 then raise exception`, `p_slots > 20 then raise exception`],
  ["the setter has no upper limit", `p_slots > 200 then raise exception`, `p_slots > 100000 then raise exception`],
  ["the table still stops at 20", `between 1 and 200)`, `between 1 and 20)`],
  ["lowering the number ignores upcoming appointments", `and a.resource_id in (select public.nxq_booking_lane(ws.id, g) from generate_series(p_slots + 1, 200) g)`, `and false`],
  ["setting the number changes every business", `where id = ws.id;\n  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);`, `where true;\n  return jsonb_build_object('ok', true, 'parallel_slots', p_slots);`],
  ["the request form refuses as soon as one place is used", `>= workspace.parallel_slots\n  then raise exception`, `>= 1\n  then raise exception`],
  ["the load helper is open to visitors", `revoke all on function public.nxq_booking_peak_load(uuid, timestamptz, timestamptz) from public, anon, authenticated;`, ``],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS\s+regression 316_booking_pending_requests_count\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched migration: its test is green" : "FAIL  untouched migration: its test is not green");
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
