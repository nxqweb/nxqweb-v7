// How many people can be booked at the same time (migration 28 draft; waits for its promotion, see docs/drafts/patches/28_booking_parallel_slots_card.patch).
// Two owner-only functions: read the number and set it. Nothing here confirms, charges or messages anyone.
import type { SupabaseClient } from "@supabase/supabase-js";

export const parallelSlotsMin = 1;
export const parallelSlotsMax = 200;

export type ParallelSlotsApi = {
  load: () => Promise<number>;
  save: (slots: number) => Promise<number>;
};

// Accepts what the owner typed; returns a whole number from 1 to 200, or null when it is not one.
export function parseParallelSlots(value: string): number | null {
  const t = String(value ?? "").trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= parallelSlotsMin && n <= parallelSlotsMax ? n : null;
}

export function friendlyParallelSlotsError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/Cancel or move them first/i.test(t)) return "Some confirmed appointments use the places you are removing. Cancel or move them first, then lower the number.";
  const range = /from 1 to (\d{1,3})/i.exec(t);
  if (range) return `Choose a number from 1 to ${range[1]}.`;
  if (/Set up booking first/i.test(t)) return "Set up booking first.";
  return "That could not be saved right now. Please try again shortly.";
}

export function createParallelSlotsApi(client: SupabaseClient): ParallelSlotsApi {
  const wholeNumber = (value: unknown) => { const n = Number(value); return Number.isInteger(n) && n >= parallelSlotsMin && n <= parallelSlotsMax ? n : parallelSlotsMin; };
  return {
    async load() {
      const result = await client.rpc("get_my_booking_parallel_slots");
      if (result.error) throw new Error(result.error.message);
      return wholeNumber(result.data);
    },
    async save(slots) {
      const result = await client.rpc("set_my_booking_parallel_slots", { p_slots: slots });
      if (result.error) throw new Error(result.error.message);
      return wholeNumber((result.data as { parallel_slots?: unknown } | null)?.parallel_slots);
    },
  };
}
