// Reads a store's orders in steps, and the few numbers the start pages show, instead of every order ever made. Draft migration 89 adds the three functions this asks for.
// Until it is applied (or when it is not there) the older function, which answers every order at once, is asked and the same answer is worked out here.
import type { SupabaseClient } from "@supabase/supabase-js";
import { findInList } from "./shortList.ts";

type Row = Record<string, unknown>;
type Failure = { message: string; code?: string };
export type OrdersShown = "all" | "open" | "unpaid" | "to_send";
export type OrdersAsk = { show: OrdersShown; search: string; limit: number };
export type OrdersSummary = { orders?: number; new_orders?: number; open_orders?: number; completed_orders?: number };
export type OrdersPage<T> = { orders: T[]; matching: number; summary: OrdersSummary };
export type OrderNumbers = { ever: number; orders: number; placedToday: number; unpaid: number; awaitingPayment: number; toSend: number; readyForPickup: number; toSendNext: Row[] };

export const orderStep = 50;
export const mostOrders = 500; // the most one answer holds; older ones are found by searching
export const showWords: Record<OrdersShown, string> = { all: "All orders", open: "Still open", unpaid: "Waiting for payment", to_send: "To pack or send" };

const record = (value: unknown): Row => (value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {});
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.map(record) : []);
const number = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const placedAt = (order: Row): number => Date.parse(text(order.placed_at)) || 0;
const inHand = (order: Row) => order.fulfillment_status === "new" || order.fulfillment_status === "processing";

// The same rules as in the database function, for the older answer.
const settled = new Set(["paid", "refunded", "partially_refunded"]);
export const isUnpaid = (order: Row) => order.is_test !== true && !settled.has(text(order.payment_status)) && order.fulfillment_status !== "cancelled" && order.fulfillment_status !== "refunded";
export const isAwaitingPayment = (order: Row) => order.is_test !== true && inHand(order) && order.payment_status === "pending";
export const isToSend = (order: Row) => order.is_test !== true && inHand(order) && (order.payment_status === "paid" || order.payment_status === "partially_refunded");
const isOpen = (order: Row) => inHand(order) || order.fulfillment_status === "ready_for_pickup" || order.fulfillment_status === "shipped";
const kept: Record<OrdersShown, (order: Row) => boolean> = { all: () => true, open: isOpen, unpaid: isUnpaid, to_send: isToSend };

const searchText = (order: Row) => `${text(order.order_number)} ${text(order.customer_name)} ${text(order.customer_email)}`;

export function pageFromEverything<T>(answer: unknown, ask: OrdersAsk): OrdersPage<T> {
  const found = findInList(rows(record(answer).orders).filter(kept[ask.show]), searchText, ask.search).sort((a, b) => placedAt(b) - placedAt(a));
  return { orders: found.slice(0, ask.limit) as T[], matching: found.length, summary: record(record(answer).summary) as OrdersSummary };
}

export function numbersFromEverything(answer: unknown, dayStart: string): OrderNumbers {
  const every = rows(record(answer).orders); const real = every.filter((order) => order.is_test !== true); const since = Date.parse(dayStart); const waiting = real.filter(isToSend);
  return {
    ever: every.length, orders: real.length, placedToday: real.filter((order) => placedAt(order) >= since).length, unpaid: real.filter(isUnpaid).length, awaitingPayment: real.filter(isAwaitingPayment).length, toSend: waiting.length,
    readyForPickup: real.filter((order) => order.fulfillment_status === "ready_for_pickup").length, toSendNext: waiting.sort((a, b) => placedAt(a) - placedAt(b)).slice(0, 20),
  };
}

export function numbersFromAnswer(answer: unknown): OrderNumbers {
  const got = record(answer);
  return { ever: number(got.ever), orders: number(got.orders), placedToday: number(got.placed_today), unpaid: number(got.unpaid), awaitingPayment: number(got.awaiting_payment), toSend: number(got.to_send), readyForPickup: number(got.ready_for_pickup), toSendNext: rows(got.to_send_next) };
}

// Not there yet: the database does not know the function, or does not have it on the list for a staff login.
const notThere = (error: Failure & { hint?: string }) => error.code === "PGRST202" || error.hint === "staff_not_allowed" || error.message === "This is not available right now.";

export async function readOrders<T>(client: SupabaseClient, ask: OrdersAsk): Promise<{ page: OrdersPage<T> | null; error: Failure | null }> {
  const asked = await client.rpc("get_my_commerce_orders_page", { p_show: ask.show, p_search: ask.search.trim().slice(0, 80), p_limit: Math.min(ask.limit, mostOrders) });
  if (!asked.error) { const got = record(asked.data); return { page: { orders: rows(got.orders) as T[], matching: number(got.matching), summary: record(got.summary) as OrdersSummary }, error: null }; }
  if (!notThere(asked.error)) return { page: null, error: asked.error };
  const older = await client.rpc("get_my_commerce_orders");
  return older.error ? { page: null, error: older.error } : { page: pageFromEverything<T>(older.data, ask), error: null };
}

/** dayStart: when today began for the person looking, so "new today" is their own day. */
export async function readOrderNumbers(client: SupabaseClient, dayStart: string): Promise<{ numbers: OrderNumbers | null; error: Failure | null }> {
  const asked = await client.rpc("get_my_commerce_order_numbers", { p_day_start: dayStart });
  if (!asked.error) return { numbers: numbersFromAnswer(asked.data), error: null };
  if (!notThere(asked.error)) return { numbers: null, error: asked.error };
  const older = await client.rpc("get_my_commerce_orders");
  return older.error ? { numbers: null, error: older.error } : { numbers: numbersFromEverything(older.data, dayStart), error: null };
}

/** The store's name, state and product counts, in the shape of get_my_commerce_catalog without the products. */
export async function readStoreNumbers(client: SupabaseClient): Promise<{ data: unknown; error: Failure | null }> {
  const asked = await client.rpc("get_my_commerce_store_numbers");
  return asked.error && notThere(asked.error) ? client.rpc("get_my_commerce_catalog") : asked;
}

export const startOfToday = (now = new Date()): string => new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
