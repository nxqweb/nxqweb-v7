// Confirmed appointments on the business's booking page (src/lib/bookingAppointments.ts, pages/ClientBooking.tsx, migration 308). Offline: no database.
import fs from "node:fs";
import { appointmentForRequest, appointmentRowsFromRows, confirmedRequestIds, createAppointmentsApi, friendlyAppointmentError, groupAppointmentsByDay, newAppointmentTime, splitAppointments } from "../src/lib/bookingAppointments.ts";

let failures = 0;
function check(name, ok) { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; }
const read = (p) => fs.readFileSync(p, "utf8");

const rows = appointmentRowsFromRows([
  { id: "b", request_id: "r2", starts_at: "2026-12-15T18:00:00+00:00", ends_at: "2026-12-15T19:00:00+00:00" },
  { id: "a", request_id: "r1", starts_at: "2026-12-14T17:00:00+00:00", ends_at: "2026-12-14T18:00:00+00:00" },
  { id: "c", request_id: null, starts_at: "2026-12-14T20:00:00+00:00", ends_at: "2026-12-14T21:00:00+00:00" },
  { id: "bad1", starts_at: "nope", ends_at: "2026-12-14T21:00:00+00:00" }, { id: "bad2", starts_at: "2026-12-14T21:00:00+00:00", ends_at: "2026-12-14T21:00:00+00:00" }, { starts_at: "2026-12-14T17:00:00+00:00", ends_at: "2026-12-14T18:00:00+00:00" }, null,
]);
check("rows are sorted by time and junk (bad times, empty length, no id) is dropped", rows.map((r) => r.id).join() === "a,c,b" && appointmentRowsFromRows(null).length === 0);
check("a request counts as confirmed only when an appointment points at it", confirmedRequestIds(rows).has("r1") && confirmedRequestIds(rows).has("r2") && confirmedRequestIds(rows).size === 2 && appointmentForRequest(rows, "r3") === null && appointmentForRequest(rows, "r1")?.id === "a");
const groups = groupAppointmentsByDay(rows, "America/Los_Angeles");
check("days are the business's own days, oldest first", groups.length === 2 && groups[0].dateKey === "2026-12-14" && groups[0].rows.length === 2 && groups[1].dateKey === "2026-12-15" && /Monday/.test(groups[0].label));
check("late evening in the business's zone stays on its own day, not the UTC day", groupAppointmentsByDay(appointmentRowsFromRows([{ id: "z", starts_at: "2026-12-15T05:30:00+00:00", ends_at: "2026-12-15T06:30:00+00:00" }]), "America/Los_Angeles")[0].dateKey === "2026-12-14");
check("database words become plain ones and raw text never leaks", /already taken/.test(friendlyAppointmentError("That time is already taken for this person.")) && /already passed/.test(friendlyAppointmentError("That time has already passed.")) && /Only a new or in-progress/.test(friendlyAppointmentError("Only a new or in-progress request can be confirmed."))
  && !/relation|syntax|constraint|exclusion/i.test(friendlyAppointmentError('conflicting key value violates exclusion constraint "x"')) && friendlyAppointmentError(undefined).length > 10);

const sql = read("supabase/migrations/308_booking_confirmed_appointments.sql");
const arg = (name) => sql.match(new RegExp(`function public\\.${name}\\(([^)]*)\\)`))?.[1] ?? "";
const seen = [];
const fakeTable = { select: (cols) => { seen.push({ cols }); const chain = { eq: (c, v) => { seen.push({ eq: [c, v] }); return chain; }, gte: () => chain, lt: () => chain, order: () => chain, limit: async () => ({ data: [{ id: "a", request_id: "r1", starts_at: "2026-12-14T17:00:00+00:00", ends_at: "2026-12-14T18:00:00+00:00" }], error: null }) }; return chain; } };
const fake = { rpc: async (name, args) => { seen.push({ name, args }); return { data: { ok: true, appointment_id: "new-id", repeated: true }, error: null }; }, from: (t) => { seen.push({ table: t }); return fakeTable; } };
const api = createAppointmentsApi(fake);
const confirmed = await api.confirmRequest("r1");
await api.cancelAppointment("a");
const listed = await api.listAppointments("2026-12-01T00:00:00Z", "2027-03-01T00:00:00Z");
const confirmCall = seen.find((s) => s.name === "confirm_my_booking_request"); const cancelCall = seen.find((s) => s.name === "cancel_my_booking_appointment");
check("confirm and cancel use the database functions' own argument names; no staff person is chosen (the shared calendar)", Object.keys(confirmCall.args).every((k) => arg("confirm_my_booking_request").includes(`${k} `)) && confirmCall.args.p_staff_profile_id === null && Object.keys(cancelCall.args).every((k) => arg("cancel_my_booking_appointment").includes(`${k} `)) && confirmed.appointmentId === "new-id" && confirmed.repeated);
check("the list reads only confirmed appointments, no contact details", seen.some((s) => s.table === "booking_confirmed_appointments") && seen.some((s) => s.eq && s.eq[0] === "status" && s.eq[1] === "confirmed") && !/contact|email|phone/.test(seen.find((s) => s.cols)?.cols ?? "") && listed.length === 1);
check("a database error is thrown, never swallowed", await createAppointmentsApi({ rpc: async () => ({ data: null, error: { message: "That time is already taken for this person." } }), from: fake.from }).confirmRequest("r").then(() => false, (e) => /already taken/.test(e.message)));
check("the functions are for signed-in users only (not visitors)", /grant execute on function public\.confirm_my_booking_request\(uuid, uuid\) to authenticated/.test(sql) && /grant execute on function public\.cancel_my_booking_appointment\(uuid\) to authenticated/.test(sql) && /revoke all on function public\.confirm_my_booking_request\(uuid, uuid\) from public, anon/.test(sql));

const cfg = read("src/lib/bookingConfig.ts"); const gw = read("src/lib/bookingSupabaseGateway.ts"); const page = read("src/pages/ClientBooking.tsx");
check("the switch is ON because 308 is applied on staging, and the gateway still has no appointments at all when it is switched off", /export const ownerAppointmentsOn = true;/.test(cfg) && /\.\.\.\(options\.appointments \? \{ appointments: createAppointmentsApi\(client\) \} : \{\}\)/.test(gw));
check("every new control is behind the switch (the page shows the old text when off)", /\{appointmentsApi \? \(\s*<section className="panel panel-wide" data-testid="booking-appointments"/.test(page) && /appointmentsApi && !appointmentForRequest\(appointments, row\.id\) && \(row\.status === "requested"/.test(page) && /does not confirm appointments, send reminders or take payments/.test(page));
check("confirm, cancel and decline-a-confirmed-request all ask first and say the customer is NOT messaged, unless emails to customers really go out (draft 72)", /window\.confirm\(`Confirm \$\{row\.contactName\}/.test(page) && /window\.confirm\(`Cancel the confirmed appointment/.test(page) && (page.match(/does not message them, so tell them yourself/g) ?? []).length === 3);
check("declining or cancelling a confirmed request is allowed (migration 311 cancels the appointment for it): the buttons are always there, the business is asked first, the appointment list is reloaded, and the page says so", !/!\(appointmentsApi && appointmentForRequest\(appointments, row\.id\)\) \? <>/.test(page) && /onClick=\{\(\) => updateRequest\(row, "declined"\)\}>Decline/.test(page) && /onClick=\{\(\) => updateRequest\(row, "cancelled"\)\}>Mark cancelled/.test(page) && /Their confirmed appointment is cancelled too and the time becomes free again/.test(page) && /if \(frees\) await loadAppointments\(\)/.test(page) && /Declining or cancelling this request also cancels the appointment and frees the time/.test(page) && !/Cancel the appointment below before you decline/.test(page));
check("only declining or cancelling asks (moving a request to new or in progress never touches the appointment)", /\(status === "declined" \|\| status === "cancelled"\)/.test(page) && /const frees = Boolean\(appointmentsApi && appointmentForRequest\(appointments, row\.id\)\)/.test(page));
// ===== after it is confirmed: moving, and whether they came (migration 355)
const at = Date.parse("2026-12-15T12:00:00Z");
check("an older database keeps one list from yesterday on, with no follow-up buttons", (() => { const s = splitAppointments(rows, at); return !s.canFollowUp && s.coming.map((r) => r.id).join() === "a,c,b" && s.past.length === 0 && splitAppointments(rows, at + 3 * 86400000).coming.length === 0; })());
const followed = appointmentRowsFromRows([{ id: "p", starts_at: "2026-12-14T17:00:00Z", ends_at: "2026-12-14T18:00:00Z", visit_outcome: "no_show" }, { id: "q", starts_at: "2026-12-15T11:00:00Z", ends_at: "2026-12-15T13:00:00Z", visit_outcome: null }, { id: "n", starts_at: "2026-12-16T11:00:00Z", ends_at: "2026-12-16T13:00:00Z", visit_outcome: null }]);
check("with the new column, what has started moves to its own list, newest first", (() => { const s = splitAppointments(followed, at); return s.canFollowUp && s.coming.map((r) => r.id).join() === "n" && s.past.map((r) => r.id).join() === "q,p" && s.past[1].outcome === "no_show" && s.past[0].outcome === ""; })());
check("a new time is read in the business's own zone", newAppointmentTime("2026-12-16", "09:30", "America/Los_Angeles", at).startIso === "2026-12-16T17:30:00.000Z");
check("no day, a past time and an hour that does not exist are explained", /Choose a day/.test(newAppointmentTime("", "09:30", "America/Los_Angeles", at).problem) && /already passed/.test(newAppointmentTime("2026-12-15", "03:00", "America/Los_Angeles", at).problem) && /clocks change/.test(newAppointmentTime("2027-03-14", "02:30", "America/Los_Angeles", at).problem));
await api.moveAppointment("a", "2026-12-16T17:30:00.000Z"); await api.markVisit("a", "no_show"); await api.markVisit("a", "");
const calls = seen.filter((s) => /move_my_booking|mark_my_booking/.test(s.name ?? ""));
check("move and note use the database's own argument names, and an empty note clears it", calls[0].args.p_appointment_id === "a" && calls[0].args.p_starts_at === "2026-12-16T17:30:00.000Z" && calls[1].args.p_outcome === "no_show" && calls[2].args.p_outcome === null);
check("the buttons follow the database: nothing new shows before it can store them", /const followUp = may && canFollowUp;/.test(page) && /onMove=\{followUp \?/.test(page) && /onVisit=\{followUp \?/.test(page));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll booking appointments checks passed.");
