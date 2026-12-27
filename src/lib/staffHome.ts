// What a staff member sees first: a few numbers about today and what waits for them, only from the areas their role reaches. Plain logic, so a Node test can check it.
// No money made, no plan, no settings: those belong to the main account. The answers come from the same functions the staff pages already use (client_staff_actions), so no database change is needed.
import type { AppointmentRow } from "./bookingAppointments";
import type { BookingRequestRow } from "./bookingGateway";
import { buildTodayView } from "./bookingToday.ts";
import { summarizeOrderAttention, type OrderLike } from "./orderAttention.ts";
import type { StaffAccess } from "./staffAccess";

export type StaffTile = { key: string; label: string; value: string; note: string; href: string; waits: boolean };
export type StaffTask = { key: string; title: string; note: string; href: string };
export type StaffDay = { key: string; day: string; count: number; today: boolean };
export type StaffSection = { tiles: StaffTile[]; tasks: StaffTask[]; week?: StaffDay[] };

const ORDERS = "/client/commerce/orders", REQUESTS = "/client/commerce/requests", PRODUCTS = "/client/commerce/products", STOCK = "/client/commerce/inventory";
const BOOKING = "/client/booking", TODAY = "/client/today", LEADS = "/client/business/leads";
const DAY = 86_400_000;
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const rows = (value: unknown) => (Array.isArray(value) ? value.map(record) : []);
const text = (value: unknown) => (typeof value === "string" ? value : "");
const tile = (key: string, label: string, count: number, note: string, href: string, waits = false): StaffTile => ({ key, label, value: String(count), note, href, waits: waits && count > 0 });
const dayKey = (ms: number, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));

/** "since today", "since yesterday", "for 5 days": how long something waits already. */
export function waitingSince(iso: unknown, nowMs: number, timeZone?: string): string {
  const at = Date.parse(text(iso));
  if (!Number.isFinite(at)) return "";
  const days = Math.round((Date.parse(dayKey(nowMs, timeZone)) - Date.parse(dayKey(at, timeZone))) / DAY);
  return days <= 0 ? "since today" : days === 1 ? "since yesterday" : `for ${days} days`;
}
export function greeting(name: string, hour: number): string {
  const hello = hour < 5 ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  return name.trim() ? `${hello}, ${name.trim()}` : hello;
}

export function orderSection(answer: unknown, access: StaffAccess, nowMs: number, timeZone?: string): StaffSection {
  const orders = rows(record(answer).orders).filter((order) => order.is_test !== true);
  const { awaitingPayment, toShip } = summarizeOrderAttention({ orders });
  const today = dayKey(nowMs, timeZone);
  const placed = orders.filter((order) => { const at = Date.parse(text(order.placed_at)); return Number.isFinite(at) && dayKey(at, timeZone) === today; }).length;
  const pickup = orders.filter((order) => order.fulfillment_status === "ready_for_pickup").length;
  const tiles = [tile("orders-today", "New orders today", placed, "All orders", ORDERS), tile("to-send", "To pack or send", toShip, "Paid and waiting", ORDERS, true)];
  if (pickup) tiles.push(tile("pickup", "Ready for pickup", pickup, "The customer comes by", ORDERS));
  // Only a manager may say that money arrived, so only a manager is told about it.
  if (access.areas.money === "change" && awaitingPayment) tiles.push(tile("payment", "Payment to confirm", awaitingPayment, "Did the money arrive?", ORDERS, true));
  const tasks = orders.filter((order) => summarizeOrderAttention({ orders: [order as OrderLike] }).toShip === 1)
    .sort((a, b) => Date.parse(text(a.placed_at)) - Date.parse(text(b.placed_at)))
    .map((order): StaffTask => ({ key: `order-${text(order.id)}`, title: `Pack order ${text(order.order_number)}`, note: ["Paid", waitingSince(order.placed_at, nowMs, timeZone)].filter(Boolean).join(", waiting "), href: ORDERS }));
  return { tiles, tasks };
}

export function requestSection(answer: unknown, nowMs: number, timeZone?: string): StaffSection {
  const fresh = rows(answer).filter((request) => request.status === "new").sort((a, b) => Date.parse(text(a.created_at)) - Date.parse(text(b.created_at)));
  if (!fresh.length) return { tiles: [], tasks: [] };
  return {
    tiles: [tile("requests", "New customer requests", fresh.length, "Questions and custom orders", REQUESTS, true)],
    tasks: fresh.map((request) => ({ key: `request-${text(request.id)}`, title: `Answer ${text(request.customer_name) || "a customer"}`, note: ["Customer request", waitingSince(request.created_at, nowMs, timeZone)].filter(Boolean).join(", waiting "), href: REQUESTS })),
  };
}

export function productSection(answer: unknown): StaffSection {
  const store = record(record(answer).storefront), sum = record(record(answer).summary);
  const count = (key: string) => { const value = Number(sum[key]); return Number.isFinite(value) && value > 0 ? value : 0; };
  const hidden = count("draft_products"), out = count("out_of_stock_variants"), low = Math.max(count("low_stock_variants") - out, 0);
  const tiles = [tile("products", "Products", count("products"), hidden ? `${hidden} not shown yet` : "All of them", PRODUCTS)];
  // A store that does not count its stock would show every product as sold out.
  if (store.inventory_tracking_enabled !== false) tiles.push(tile("sold-out", "Sold out", out, "Nothing left", STOCK, true), tile("low", "Running low", low, "Order more soon", STOCK, true));
  return { tiles, tasks: [] };
}

export function bookingSection(appointments: AppointmentRow[], requests: BookingRequestRow[], timeZone: string, nowMs: number): StaffSection {
  const view = buildTodayView(appointments, requests, timeZone, nowMs);
  const clock = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(ms));
  const next = view.appointments.find((one) => one.id === view.nextUpId);
  const byDay = new Map<string, number>();
  for (const one of appointments) { const key = dayKey(one.startsAtMs, timeZone); byDay.set(key, (byDay.get(key) ?? 0) + 1); }
  const first = Date.parse(`${dayKey(nowMs, timeZone)}T12:00:00Z`);
  const week = Array.from({ length: 7 }, (_, index): StaffDay => {
    const at = new Date(first + index * DAY), key = at.toISOString().slice(0, 10);
    return { key, day: index === 0 ? "Today" : new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(at), count: byDay.get(key) ?? 0, today: index === 0 };
  });
  return {
    week,
    tiles: [
      tile("appointments", "Appointments today", view.appointments.length, next ? (next.startsAtMs <= nowMs ? `Now: ${next.name}` : `Next at ${clock(next.startsAtMs)}`) : view.appointments.length ? "All done for today" : "Nothing booked", TODAY),
      tile("to-answer", "Requests to answer", view.waiting.length, "People who want a time", BOOKING, true),
    ],
    tasks: view.waiting.map((request) => ({ key: `booking-${request.id}`, title: `Answer ${request.name}`, note: `Wants ${new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(new Date(request.startMs))}, ${clock(request.startMs)}`, href: BOOKING })),
  };
}

export function leadSection(answer: unknown, nowMs: number, timeZone?: string): StaffSection {
  const page = record(answer), fresh = rows(page.rows).filter((lead) => lead.status === "new");
  const count = tile("leads", "New leads", fresh.length, "From the website", LEADS, true);
  return {
    tiles: [page.has_more === true ? { ...count, value: `${fresh.length}+` } : count],
    tasks: [...fresh].sort((a, b) => Date.parse(text(a.created_at)) - Date.parse(text(b.created_at)))
      .map((lead) => ({ key: `lead-${text(lead.id)}`, title: `Get back to ${text(lead.contact_name) || "a visitor"}`, note: ["Website lead", waitingSince(lead.created_at, nowMs, timeZone)].filter(Boolean).join(", waiting "), href: LEADS })),
  };
}

/** The first few things to do, taking turns between the areas, so twenty orders never push out the one booking request. */
export function firstTasks(lists: StaffTask[][], most = 6): { shown: StaffTask[]; more: number } {
  const all = lists.reduce((sum, list) => sum + list.length, 0), shown: StaffTask[] = [];
  for (let turn = 0; shown.length < Math.min(most, all); turn += 1) for (const list of lists) if (list[turn] && shown.length < most) shown.push(list[turn]);
  return { shown, more: all - shown.length };
}
