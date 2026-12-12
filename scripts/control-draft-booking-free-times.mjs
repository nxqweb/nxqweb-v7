// CONTROL RUN for scripts/sql/local-full-schema/regression/309_booking_public_free_times.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 22 at a time, runs the full-schema test, and demands that draft 22's own test goes red. The file is always restored afterwards.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/309_booking_public_free_times.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose (each is a second lock that another check already covers, so no input can reach it): the start-of-slot clock-change check (the end-of-slot check already drops those times) and the backwards-range check (an empty range yields no rows anyway).
const mutants = [
  ["taken times are still offered", `      where a.workspace_id = u.wid and a.resource_id = u.wid and a.status = 'confirmed'\n        and a.blocked_during`, `      where false and a.workspace_id = u.wid and a.resource_id = u.wid and a.status = 'confirmed'\n        and a.blocked_during`],
  ["buffers are ignored", `tstzrange(u.su - make_interval(mins => u.bb), u.su + make_interval(mins => u.dur + u.ba), '[)')`, `tstzrange(u.su, u.su + make_interval(mins => u.dur), '[)')`],
  ["only the before-buffer is ignored", `u.su - make_interval(mins => u.bb)`, `u.su`],
  ["only the after-buffer is ignored", `u.dur + u.ba)`, `u.dur)`],
  ["back-to-back times are hidden", `u.su + make_interval(mins => u.dur + u.ba), '[)')`, `u.su + make_interval(mins => u.dur + u.ba), '[]')`],
  ["a named person's booking hides the shared list", `where a.workspace_id = u.wid and a.resource_id = u.wid and a.status = 'confirmed'`, `where a.workspace_id = u.wid and a.status = 'confirmed'`],
  ["cancelled times stay hidden", `a.resource_id = u.wid and a.status = 'confirmed'`, `a.resource_id = u.wid`],
  ["duplicate times from overlapping rules", `select distinct u.su,`, `select u.su,`],
  ["times off the five-minute mark are offered", `  where extract(second from u.local_start) = 0 and mod(extract(minute from u.local_start)::integer, 5) = 0\n    and (u.su at time zone u.tz)`, `  where true\n    and (u.su at time zone u.tz)`],
  ["expired rules still add times", `      and (r.effective_until is null or r.effective_until >= d.day::date)\n`, ``],
  ["rules not yet started add times", `      and (r.effective_from is null or r.effective_from <= d.day::date)\n`, ``],
  ["switched-off rules add times", `r.staff_profile_id is null and r.active\n`, `r.staff_profile_id is null\n`],
  ["one person's own hours show on the shared list", `r.workspace_id = w.id and r.staff_profile_id is null and r.active`, `r.workspace_id = w.id and r.active`],
  ["the notice time is ignored", `    and u.su >= now() + make_interval(mins => u.lead)\n`, ``],
  ["the how-far-ahead limit is ignored", `    and u.su <= now() + make_interval(days => u.adv)\n`, ``],
  ["times that cross the clock change are shown", `    and ((u.su + make_interval(mins => u.dur)) at time zone u.tz) = u.local_start + make_interval(mins => u.dur)\n`, ``],
  ["group services show times", `and v.active and v.capacity = 1`, `and v.active`],
  ["retired services show times", `and v.active and v.capacity = 1`, `and v.capacity = 1`],
  ["private businesses show times", `and x.public_enabled and x.status = 'ready'`, `and x.status = 'ready'`],
  ["businesses that are not ready show times", `and x.public_enabled and x.status = 'ready'`, `and x.public_enabled`],
  ["suspended or unapproved clients show times", ` and public.nxq_booking_client_ok(x.client_id)`, ``],
  ["any business answers for any slug", `where x.public_slug = lower(btrim(coalesce(p_slug, '')))`, `where true`],
  ["the 14 day limit is gone", ` and p_date_to - p_date_from <= 13`, ``],
  ["visitors cannot read free times", `to anon, authenticated;`, `to authenticated;`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const draftOk = (out) => /PASS regression 309_booking_public_free_times\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(draftOk(baseOut) ? "PASS  untouched draft: its test is green" : "FAIL  untouched draft: its test is not green");
  if (!draftOk(baseOut)) bad += 1;
  for (const [name, from, to] of mutants) {
    const count = original.split(from).length - 1;
    if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); continue; }
    fs.writeFileSync(file, original.replace(from, () => to));
    const res = runAll();
    const out = `${res.stdout}${res.stderr}`;
    if (draftOk(out)) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
  }
} finally {
  fs.writeFileSync(file, original);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
