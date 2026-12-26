// CONTROL RUN for scripts/sql/local-full-schema/regression/308_booking_confirmed_appointments.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 21 at a time, runs the full-schema test, and demands that draft 21's own test goes red. The file is always restored afterwards.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/308_booking_confirmed_appointments.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose: the cancel update's own workspace filter is a second lock behind the "Appointment not found" check, so no input can reach it.
const mutants = [
  ["the database allows overlapping appointments", `  exclude using gist (workspace_id with =, resource_id with =, blocked_during with &&) where (status = 'confirmed')\n`, `  check (true)\n`],
  ["cancelled appointments still block time", `with &&) where (status = 'confirmed')`, `with &&)`],
  ["different people block each other", `exclude using gist (workspace_id with =, resource_id with =, blocked_during with &&)`, `exclude using gist (workspace_id with =, blocked_during with &&)`],
  ["buffers are ignored", `req.requested_start_at - make_interval(mins => coalesce(svc.buffer_before_minutes, 0)), req.requested_end_at + make_interval(mins => coalesce(svc.buffer_after_minutes, 0))`, `req.requested_start_at, req.requested_end_at`],
  ["back-to-back is refused", `req.requested_end_at + make_interval(mins => coalesce(svc.buffer_after_minutes, 0)), '[)')`, `req.requested_end_at + make_interval(mins => coalesce(svc.buffer_after_minutes, 0)), '[]')`],
  ["a business can confirm another business's request", `where id = p_request_id and workspace_id = ws.id for update;`, `where id = p_request_id for update;`],
  ["a business can cancel another business's appointment", `if not exists (select 1 from public.booking_confirmed_appointments where id = p_appointment_id and workspace_id = ws.id) then`, `if not exists (select 1 from public.booking_confirmed_appointments where id = p_appointment_id) then`],
  ["confirming twice writes twice", `  if found then return jsonb_build_object('ok', true, 'appointment_id', existing.id, 'repeated', true); end if;\n`, ``],
  ["a past time can be confirmed", `  if req.requested_start_at <= now() then raise exception 'That time has already passed.'; end if;\n`, ``],
  ["a declined request can be confirmed", `  if req.status not in ('requested', 'needs_review') then raise exception 'Only a new or in-progress request can be confirmed.'; end if;\n`, ``],
  ["a group service can be confirmed", `    if svc.capacity > 1 then raise exception 'Group services with more than one place are not supported yet.'; end if;\n`, ``],
  ["an inactive or foreign staff member can be used", `s.workspace_id = ws.id and s.status = 'active'`, `true`],
  ["anon can confirm", `grant execute on function public.confirm_my_booking_request(uuid, uuid) to authenticated;`, `grant execute on function public.confirm_my_booking_request(uuid, uuid) to anon, authenticated;`],
  ["anon can cancel", `grant execute on function public.cancel_my_booking_appointment(uuid) to authenticated;`, `grant execute on function public.cancel_my_booking_appointment(uuid) to anon, authenticated;`],
  ["clients can write the table directly", `grant select on public.booking_confirmed_appointments to authenticated;`, `grant select, insert, update, delete on public.booking_confirmed_appointments to authenticated;`],
  ["anon can read the table directly", `grant select on public.booking_confirmed_appointments to authenticated;`, `grant select on public.booking_confirmed_appointments to anon, authenticated;`],
  ["every business can read every appointment", `using (client_id = public.current_client_id() or public.is_nxq_owner())`, `using (true)`],
  ["erasing a request frees its time", `request_id uuid references public.booking_appointment_requests(id) on delete set null,`, `request_id uuid references public.booking_appointment_requests(id) on delete cascade,`],
  ["the public busy list ignores the public switch", `and w.public_enabled and w.status = 'ready'`, `and w.status = 'ready'`],
  ["the public busy list shows paused businesses", `and w.public_enabled and w.status = 'ready'`, `and w.public_enabled`],
  ["the public busy list shows cancelled time", `a.resource_id = w.id and a.status = 'confirmed'`, `a.resource_id = w.id`],
  ["the public busy list shows named people's appointments", ` and a.resource_id = w.id and a.status = 'confirmed'`, ` and a.status = 'confirmed'`],
  ["the public busy list hands out internal ids", `returns table (busy_from timestamptz, busy_until timestamptz)\nlanguage sql\nsecurity definer\nstable\nset search_path = public\nas $$\n  select lower(a.blocked_during), upper(a.blocked_during)\n`, `returns table (busy_from timestamptz, busy_until timestamptz, resource_id uuid)\nlanguage sql\nsecurity definer\nstable\nset search_path = public\nas $$\n  select lower(a.blocked_during), upper(a.blocked_during), a.resource_id\n`],
  ["the public busy list has no range limit", `and p_to > p_from and p_to - p_from <= interval '31 days'`, `and p_to > p_from`],
  ["the public busy list shows other businesses", `where w.public_slug = lower(btrim(coalesce(p_slug, '')))`, `where true`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const draftOk = (out) => /PASS regression 308_booking_confirmed_appointments\.test\.sql/.test(out);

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
