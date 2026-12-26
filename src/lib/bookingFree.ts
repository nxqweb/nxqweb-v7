// Free start times for the public booking page (migration 309, get_public_booking_slots). The page still builds its own list from the opening hours; when the server's list is
// available the page KEEPS only the times the server also lists, so a time already taken by a confirmed appointment disappears. If the server cannot answer, nothing is hidden
// (requests stay requests: the business still answers each one). Plain functions so a test can check them.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SlotDay } from "./bookingTime";

// Written out here (not imported) so this file has only type imports and a plain Node test can load it.
const addDaysToDateKey = (dateKey: string, days: number) => new Date(Date.parse(`${dateKey}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

export const FREE_TIMES_MAX_DAYS_PER_CALL = 14; // the database refuses a longer range
export const FREE_TIMES_MAX_CALLS = 6;

// Splits the days the page shows into date ranges of at most 14 days each (inclusive), oldest first. Returns [] when there are no days or too many ranges would be needed.
export function freeTimeWindows(dateKeys: string[]): { from: string; to: string }[] {
  const sorted = [...new Set(dateKeys)].sort();
  if (sorted.length === 0) return [];
  const windows: { from: string; to: string }[] = [];
  let from = sorted[0];
  let limit = addDaysToDateKey(from, FREE_TIMES_MAX_DAYS_PER_CALL - 1);
  let last = from;
  for (const key of sorted) {
    if (key > limit) { windows.push({ from, to: last }); from = key; limit = addDaysToDateKey(from, FREE_TIMES_MAX_DAYS_PER_CALL - 1); }
    last = key;
  }
  windows.push({ from, to: last });
  return windows.length > FREE_TIMES_MAX_CALLS ? [] : windows;
}

// Keeps only the slots whose start the server listed; drops days left with no slots. Compared as instants, so the text format of the timestamps does not matter.
export function keepFreeSlots(days: SlotDay[], freeStartMs: ReadonlySet<number>): SlotDay[] {
  return days
    .map((day) => ({ ...day, slots: day.slots.filter((slot) => freeStartMs.has(Date.parse(slot.startIso))) }))
    .filter((day) => day.slots.length > 0);
}
export function parseFreeStarts(rows: unknown): number[] {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => (row && typeof row === "object" ? Date.parse(String((row as { slot_start?: unknown }).slot_start ?? "")) : NaN))
    .filter((ms) => Number.isFinite(ms));
}

// The call to migration 309. Used by the public gateway only when the switch in bookingConfig.ts is on. A database error is thrown; the page then hides nothing.
export function createFreeTimesFetcher(client: Pick<SupabaseClient, "rpc">) {
  return async function freeTimes(slug: string, serviceKey: string, dateFrom: string, dateTo: string, staffKey?: string): Promise<number[]> {
    // A named person has their own list (draft 32); "anyone" keeps the shared list.
    const result = staffKey
      ? await client.rpc("get_public_booking_slots_for_person", { p_slug: slug, p_service_key: serviceKey, p_date_from: dateFrom, p_date_to: dateTo, p_staff_key: staffKey })
      : await client.rpc("get_public_booking_slots", { p_slug: slug, p_service_key: serviceKey, p_date_from: dateFrom, p_date_to: dateTo });
    if (result.error) throw new Error(result.error.message);
    return parseFreeStarts(result.data);
  };
}
