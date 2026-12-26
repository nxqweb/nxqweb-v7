// Confirmed appointments for the business (migration 308). A confirmed time can never overlap another one: the database refuses it. This file holds the plain logic and the
// calls so a Node test can check them. The page shows these controls only when the switch in bookingConfig.ts is on (it stays OFF until 308 is applied).
import type { SupabaseClient } from "@supabase/supabase-js";
import { zonedTimeToUtcMs } from "./bookingTime.ts";

export type VisitOutcome = "came" | "no_show" | ""; // written down by the business after the start time; "" = nothing noted
// `outcome` is there only when the database can store it (migration 355). Without it the page shows neither "Move" nor "Did not come".
export type AppointmentRow = { id: string; requestId: string | null; startsAtMs: number; endsAtMs: number; outcome?: VisitOutcome };
export type AppointmentsApi = {
  confirmRequest: (requestId: string) => Promise<{ appointmentId: string; repeated: boolean }>;
  cancelAppointment: (appointmentId: string) => Promise<void>;
  moveAppointment?: (appointmentId: string, startIso: string) => Promise<{ customerEmailed: boolean }>;
  markVisit?: (appointmentId: string, outcome: VisitOutcome) => Promise<void>;
  listAppointments: (fromIso: string, toIso: string) => Promise<AppointmentRow[]>;
};

export function appointmentRowsFromRows(rows: unknown): AppointmentRow[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>) : {}))
    .map((r) => ({ id: typeof r.id === "string" ? r.id : "", requestId: typeof r.request_id === "string" ? r.request_id : null, startsAtMs: Date.parse(String(r.starts_at ?? "")), endsAtMs: Date.parse(String(r.ends_at ?? "")),
      ...("visit_outcome" in r ? { outcome: (r.visit_outcome === "came" || r.visit_outcome === "no_show" ? r.visit_outcome : "") as VisitOutcome } : {}) }))
    .filter((r) => r.id && Number.isFinite(r.startsAtMs) && Number.isFinite(r.endsAtMs) && r.endsAtMs > r.startsAtMs)
    .sort((a, b) => a.startsAtMs - b.startsAtMs);
}

// The set of request ids that already have a confirmed appointment (the request list reads "confirmed" from the appointments, owner decision B1).
export const confirmedRequestIds = (rows: AppointmentRow[]): Set<string> => new Set(rows.flatMap((row) => (row.requestId ? [row.requestId] : [])));
export const appointmentForRequest = (rows: AppointmentRow[], requestId: string) => rows.find((row) => row.requestId === requestId) ?? null;

// What the page shows: times still to come, and (when the database can store how it went) those of the past week. An older database keeps showing one list, from yesterday on.
export function splitAppointments(rows: AppointmentRow[], nowMs: number): { canFollowUp: boolean; coming: AppointmentRow[]; past: AppointmentRow[] } {
  const canFollowUp = rows.some((row) => row.outcome !== undefined);
  if (!canFollowUp) return { canFollowUp, coming: rows.filter((row) => row.startsAtMs >= nowMs - 86400000), past: [] };
  return { canFollowUp, coming: rows.filter((row) => row.startsAtMs > nowMs), past: rows.filter((row) => row.startsAtMs <= nowMs).reverse() };
}

// The day and time typed for a move, read in the business's own time zone.
export function newAppointmentTime(date: string, time: string, timeZone: string, nowMs: number): { startIso: string } | { problem: string } {
  if (!date || !time) return { problem: "Choose a day and a start time." };
  const at = zonedTimeToUtcMs(date, time, timeZone);
  if (at === null) return { problem: "That time does not exist on that day, because the clocks change. Choose another one." };
  return at <= nowMs ? { problem: "That time has already passed. Choose a later one." } : { startIso: new Date(at).toISOString() };
}

// Groups appointments by local calendar day in the business's time zone, oldest first.
export function groupAppointmentsByDay(rows: AppointmentRow[], timeZone: string): { dateKey: string; label: string; rows: AppointmentRow[] }[] {
  const keyFormat = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const labelFormat = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" });
  const groups = new Map<string, { dateKey: string; label: string; rows: AppointmentRow[] }>();
  for (const row of rows) {
    const key = keyFormat.format(new Date(row.startsAtMs));
    const group = groups.get(key) ?? { dateKey: key, label: labelFormat.format(new Date(row.startsAtMs)), rows: [] };
    group.rows.push(row); groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

// What the database says, in plain words. Unknown messages never leak raw database text.
export function friendlyAppointmentError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/already taken/i.test(t)) return "That time is already taken by another confirmed appointment. Nothing was changed. Choose another time with the customer, or decline the request.";
  if (/already (been )?passed/i.test(t)) return "That time has already passed, so it cannot be used.";
  if (/Only a new or in-progress request/i.test(t)) return "Only a new or in-progress request can be confirmed.";
  if (/too far ahead/i.test(t)) return "That is more than a year away. Choose an earlier day.";
  if (/has not started yet/i.test(t)) return "You can note this once the appointment has started.";
  if (/Group services/i.test(t)) return "Group services with more than one place cannot be confirmed here yet.";
  if (/Request not found/i.test(t)) return "That request could not be found. It may already have been removed.";
  if (/Appointment not found/i.test(t)) return "That appointment could not be found.";
  if (/Set up booking first/i.test(t)) return "Set up your booking page first.";
  return "That did not work. Nothing was changed. Please try again in a moment.";
}

export function createAppointmentsApi(client: Pick<SupabaseClient, "rpc" | "from">): AppointmentsApi {
  return {
    async confirmRequest(requestId) {
      const result = await client.rpc("confirm_my_booking_request", { p_request_id: requestId, p_staff_profile_id: null });
      if (result.error) throw new Error(result.error.message);
      const data = (result.data && typeof result.data === "object" ? result.data : {}) as { appointment_id?: unknown; repeated?: unknown };
      return { appointmentId: String(data.appointment_id ?? ""), repeated: data.repeated === true };
    },
    async cancelAppointment(appointmentId) {
      const result = await client.rpc("cancel_my_booking_appointment", { p_appointment_id: appointmentId });
      if (result.error) throw new Error(result.error.message);
    },
    async moveAppointment(appointmentId, startIso) {
      const result = await client.rpc("move_my_booking_appointment", { p_appointment_id: appointmentId, p_starts_at: startIso });
      if (result.error) throw new Error(result.error.message);
      return { customerEmailed: (result.data as { customer_emailed?: unknown } | null)?.customer_emailed === true };
    },
    async markVisit(appointmentId, outcome) {
      const result = await client.rpc("mark_my_booking_visit", { p_appointment_id: appointmentId, p_outcome: outcome || null });
      if (result.error) throw new Error(result.error.message);
    },
    // Every column, because a column that is not in the database yet (visit_outcome, migration 355) must not break the list. The table holds times and ids, no contact details.
    async listAppointments(fromIso, toIso) {
      const result = await client.from("booking_confirmed_appointments").select("*").eq("status", "confirmed").gte("starts_at", fromIso).lt("starts_at", toIso).order("starts_at", { ascending: true }).limit(500);
      if (result.error) throw new Error(result.error.message);
      return appointmentRowsFromRows(result.data);
    },
  };
}
