// CONTROL RUN for scripts/sql/local-full-schema/regression/311_booking_no_double_booking_finish.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in migration 311 at a time, runs the full-schema test, and demands that migration 311 own test goes red. The file is always restored afterwards. NEVER interrupt it (it edits the file it tests).
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/311_booking_no_double_booking_finish.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose (second locks that another rule already covers, so no input can reach them): the anon grant on the submit function (the database's default privileges already give visitors execute, the same as in migration 283, so removing the line changes nothing); and (second locks that another rule already covers, so no input can reach them): the "same business" filter on the appointment lookup (the resource id already equals the
// business id), the business filter on the appointment cancel in the update function (the request was just proven to be this business's by the update above it), and the "still confirmed" filter on that cancel (cancelling twice only rewrites the cancel time).
const mutants = [
  ["a taken time is accepted", `  if exists (\n    select 1 from public.booking_confirmed_appointments a`, `  if false and exists (\n    select 1 from public.booking_confirmed_appointments a`],
  ["the refusal sentence changes", `That time is no longer available. Please choose another.`, `Sorry.`],
  ["buffers are ignored", `tstzrange(requested_start_value - make_interval(mins => service.buffer_before_minutes), requested_start_value + make_interval(mins => service.duration_minutes + service.buffer_after_minutes), '[)')`, `tstzrange(requested_start_value, requested_start_value + make_interval(mins => service.duration_minutes), '[)')`],
  ["only the before-buffer is ignored", `requested_start_value - make_interval(mins => service.buffer_before_minutes)`, `requested_start_value`],
  ["only the after-buffer is ignored", `service.duration_minutes + service.buffer_after_minutes`, `service.duration_minutes`],
  ["back-to-back times are refused", `service.buffer_after_minutes), '[)')`, `service.buffer_after_minutes), '[]')`],
  ["a named person's booking blocks the shared form", `a.workspace_id = workspace.id and a.resource_id = workspace.id and a.status = 'confirmed'`, `a.workspace_id = workspace.id and a.status = 'confirmed'`],
  ["a cancelled appointment still blocks", `a.resource_id = workspace.id and a.status = 'confirmed'`, `a.resource_id = workspace.id`],
  ["declining does not cancel the appointment", `if status_value in ('declined', 'cancelled') then`, `if false then`],
  ["only declining cancels it", `if status_value in ('declined', 'cancelled') then`, `if status_value in ('declined') then`],
  ["only cancelling cancels it", `if status_value in ('declined', 'cancelled') then`, `if status_value in ('cancelled') then`],
  ["any status change cancels it", `if status_value in ('declined', 'cancelled') then`, `if status_value is not null then`],
  ["the cancel time is not set", `set status = 'cancelled', cancelled_at = now()\n    where request_id`, `set status = 'cancelled'\n    where request_id`],
  ["a bad status is accepted", `status_value not in ('requested', 'needs_review', 'declined', 'cancelled')`, `status_value not in ('requested', 'needs_review', 'declined', 'cancelled', 'confirmed')`],
  ["visitors can manage requests", `grant execute on function public.update_my_booking_request(uuid, text, text) to authenticated;`, `grant execute on function public.update_my_booking_request(uuid, text, text) to anon, authenticated;`],
  ["the hidden field stores a real request", `if nullif(btrim(coalesce(website_value, '')), '') is not null then`, `if false then`],
  ["times off the five-minute mark are accepted", `if extract(second from local_start) <> 0 or mod(extract(minute from local_start)::integer, 5) <> 0 then`, `if false then`],
  ["unknown services are not refused", `if service.id is null then raise exception`, `if false then raise exception`],
  ["a repeated send is refused when its time got taken", `    return jsonb_build_object('ok', true, 'request_code', existing.request_code, 'status', 'requested');\n  end if;`, `    null;\n  end if;`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS regression 311_booking_no_double_booking_finish\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched migration: its test is green" : "FAIL  untouched migration: its test is not green");
  if (!testOk(baseOut)) bad += 1;
  for (const [name, from, to] of mutants) {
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
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
