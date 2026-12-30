// Locations of a business and the work that belongs to them (draft migration 90). A person on the team can work at certain locations and then only sees the orders, requests, appointments and leads of those.
// Nothing about locations shows until a business uses them, so a business with one address never meets this.
import type { SupabaseClient } from "@supabase/supabase-js";

export type Place = { id: string; name: string };
export type PlaceRules = { orders: string; bookings: string; leads: string }; // "" = decide each time
export type Places = { list: Place[]; inUse: boolean; rules: PlaceRules; people: { id: string; name: string; placeId: string }[] };
export type PlacedWork = "order" | "request" | "booking" | "lead";
type Answer = { ok: true } | { ok: false; message: string };
type Db = Pick<SupabaseClient, "rpc">;

export const noPlaces: Places = { list: [], inUse: false, rules: { orders: "", bookings: "", leads: "" }, people: [] };
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const rows = (value: unknown) => (Array.isArray(value) ? value : []).map(record);
const text = (value: unknown) => (typeof value === "string" ? value : "");

export const placeList = (value: unknown): Place[] => rows(value).filter((row) => text(row.id) && text(row.name)).map((row) => ({ id: text(row.id), name: text(row.name) }));
export function placesFrom(value: unknown): Places {
  const answer = record(value), rules = record(answer.rules);
  return {
    list: placeList(answer.places), inUse: answer.in_use === true,
    rules: { orders: text(rules.orders), bookings: text(rules.bookings), leads: text(rules.leads) },
    people: rows(answer.people).filter((row) => text(row.id)).map((row) => ({ id: text(row.id), name: text(row.name) || "No name", placeId: text(row.location_id) })),
  };
}

/** Before draft 90 is applied, and when it cannot be read, there are simply no locations. */
export async function readPlaces(client: Db): Promise<Places> {
  try { const result = await client.rpc("my_places"); return result.error ? noPlaces : placesFrom(result.data); } catch { return noPlaces; }
}

/** What stands next to a piece of work. A location that was closed since is not in the list any more. */
export const placeName = (list: Place[], id: string) => (id ? list.find((place) => place.id === id)?.name ?? "A closed location" : "Whole business");
/** "North", "North and South", "North, South and 2 more". */
export function placeWords(list: Place[], ids: string[]): string {
  if (!ids.length) return "the whole business";
  const names = ids.map((id) => placeName(list, id)), open = names.filter((name) => name !== "A closed location");
  if (!open.length) return "a closed location";
  if (open.length <= 2) return open.join(" and ");
  return `${open.slice(0, 2).join(", ")} and ${open.length - 2} more`;
}

const failed = "That did not work right now. Nothing was changed. Please try again.";
async function settle(asked: PromiseLike<{ error: { code?: string; message: string } | null }>): Promise<Answer> {
  try { const { error } = await asked; return error ? { ok: false, message: error.code === "P0001" ? error.message : failed } : { ok: true }; } catch { return { ok: false, message: failed }; }
}
const orNull = (id: string) => id || null;

/** "" takes the location away again. */
export function moveToPlace(client: Db, what: PlacedWork, id: string, place: string): Promise<Answer> {
  if (what === "order") return settle(client.rpc("place_my_order", { order_uuid: id, p_location_id: orNull(place) }));
  if (what === "request") return settle(client.rpc("place_my_customer_request", { request_id: id, p_location_id: orNull(place) }));
  if (what === "booking") return settle(client.rpc("place_my_booking_request", { p_request_id: id, p_location_id: orNull(place) }));
  return settle(client.rpc("place_my_lead", { target_lead_id: id, p_location_id: orNull(place) }));
}
export const saveRules = (client: Db, rules: PlaceRules) => settle(client.rpc("save_my_place_rules", { p_orders: orNull(rules.orders), p_bookings: orNull(rules.bookings), p_leads: orNull(rules.leads) }));
export const placePerson = (client: Db, id: string, place: string) => settle(client.rpc("place_my_booking_person", { p_staff_profile_id: id, p_location_id: orNull(place) }));
