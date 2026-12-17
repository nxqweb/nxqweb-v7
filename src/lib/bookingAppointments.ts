// Confirmed appointments for the business (migration 308). A confirmed time can never overlap another one: the database refuses it. This file holds the plain logic and the
// calls so a Node test can check them. The page shows these controls only when the switch in bookingConfig.ts is on (it stays OFF until 308 is applied).
import type { SupabaseClient } from "@supabase/supabase-js";

export type AppointmentRow = { id: string; requestId: string | null; startsAtMs: number; endsAtMs: number };
export type AppointmentsApi = {
  confirmRequest: (requestId: string) => Promise<{ appointmentId: string; repeated: boolean }>;
  cancelAppointment: (appointmentId: string) => Promise<void>;
  listAppointments: (fromIso: string, toIso: string) => Promise<AppointmentRow[]>;
};

export function appointmentRowsFromRows(rows: unknown): AppointmentRow[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>) : {}))
    .map((r) => ({ id: typeof r.id === "string" ? r.id : "", requestId: typeof r.request_id === "string" ? r.request_id : null, startsAtMs: Date.parse(String(r.starts_at ?? "")), endsAtMs: Date.parse(String(r.ends_at ?? "")) }))
    .filter((r) => r.id && Number.isFinite(r.startsAtMs) && Number.isFinite(r.endsAtMs) && r.endsAtMs > r.startsAtMs)
    .sort((a, b) => a.startsAtMs - b.startsAtMs);
}

// The set of request ids that already have a confirmed appointment (the request list reads "confirmed" from the appointments, owner decision B1).
export const confirmedRequestIds = (rows: AppointmentRow[]): Set<string> => new Set(rows.flatMap((row) => (row.requestId ? [row.requestId] : [])));
export const appointmentForRequest = (rows: AppointmentRow[], requestId: string) => rows.find((row) => row.requestId === requestId) ?? null;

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
  if (/already (been )?passed/i.test(t)) return "That time has already passed, so it cannot be confirmed.";
  if (/Only a new or in-progress request/i.test(t)) return "Only a new or in-progress request can be confirmed.";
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
    async listAppointments(fromIso, toIso) {
      const result = await client.from("booking_confirmed_appointments").select("id, request_id, starts_at, ends_at").eq("status", "confirmed").gte("starts_at", fromIso).lt("starts_at", toIso).order("starts_at", { ascending: true }).limit(500);
      if (result.error) throw new Error(result.error.message);
      return appointmentRowsFromRows(result.data);
    },
  };
}
