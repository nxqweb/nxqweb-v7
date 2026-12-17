// CONTROL RUN for docs/drafts/migrations/17_scheduler_lanes.test.sql (2026-12-04). Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 17 at a time, runs the full-schema test, and demands that draft 17's own test goes red. The file is always restored afterwards.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "docs/drafts/migrations/17_scheduler_lanes.sql";
const original = fs.readFileSync(file, "utf8");
const mutants = [
  ["failed jobs with attempts left no longer wake a lane (retries would stall)", `j.status in ('queued', 'failed')`, `j.status = 'queued'`],
  ["a job with no attempts left still wakes a lane", `\n            and j.attempts < j.max_attempts`, ``],
  ["a job scheduled for later wakes a lane now", `\n            and j.run_after <= now()`, ``],
  ["the switch starts ON", `values (true, false) on conflict`, `values (true, true) on conflict`],
  ["the switch is ignored", `if not coalesce((select s.enabled from public.nxq_scheduler_settings s where s.singleton), false) then return '{}'::text[]; end if;`, ``],
  ["a lane the owner turned off is still due", `    where l.enabled\n`, `    where true\n`],
  ["the minimum gap is ignored", `(l.last_called_at is null or l.last_called_at <= now() - make_interval(secs => l.min_gap_seconds))`, `true`],
  ["queue lanes are due even with no work", `l.kind = 'housekeeping'\n        or exists`, `true\n        or exists`],
  ["a client may read the due lanes", `grant execute on function public.nxq_scheduler_due_lanes() to service_role;`, `grant execute on function public.nxq_scheduler_due_lanes() to service_role, authenticated;`],
  ["anyone may flip the kill switch", `  if not exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()) then raise exception 'Owner access required.'; end if;\n`, ``],
  ["a client may read the lane table", `create policy nxq_scheduler_lanes_owner_read on public.nxq_scheduler_lanes for select to authenticated using (exists (select 1 from public.owner_users o where o.auth_user_id = auth.uid()));`, `create policy nxq_scheduler_lanes_owner_read on public.nxq_scheduler_lanes for select to authenticated using (true);`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const draftOk = (out) => /PASS draft 17_scheduler_lanes\.sql passes its sidecar test/.test(out);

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
