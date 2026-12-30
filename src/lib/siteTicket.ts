// One ticket for a client's website that has a shop AND a booking page: the things a visitor buys and the times they ask for, on one checkout (owner decision 2026-12-25, docs/ONE_SITE_PARTS.md).
// The products are the shop's normal cart. This file is the other half: the times, and "keep my order for me at that appointment". Pure rules, no network.
// Nothing new is promised: a time is a REQUEST the business still confirms, and an order can only wait at an appointment when the shop offers pickup.
import { formatSlot, isValidTimeZone } from "./bookingTime.ts";

export type TicketTime = {
  id: string; // also the repeat-safe key of the request, so a double press or a second try never asks twice
  serviceKey: string; serviceName: string; startIso: string; timeZone: string; staffKey: string; personName: string;
  code: string; // the request code once the business has it, "" before
};
export type SiteTicket = { times: TicketTime[]; waitAt: string }; // waitAt: the id of the time the order waits at, or ""
export const emptyTicket: SiteTicket = { times: [], waitAt: "" };
export const maxTicketTimes = 3; // the database takes three requests a day from one person

// Kept in this browser, on this website only: services and times, never a name, an email or a phone number.
export const ticketKey = (shop: string) => `site-ticket:${shop}`;
const key = /^[a-z0-9][a-z0-9-]{0,79}$/i;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max).trim() : "");
function timeFrom(value: unknown, now: number): TicketTime | null {
  const row = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const start = Date.parse(text(row.startIso, 40));
  const time = { id: text(row.id, 120), serviceKey: text(row.serviceKey, 80), serviceName: text(row.serviceName, 160), timeZone: text(row.timeZone, 60), staffKey: text(row.staffKey, 80), personName: text(row.personName, 120), code: text(row.code, 40) };
  if (!/^[A-Za-z0-9_-]{12,120}$/.test(time.id) || !key.test(time.serviceKey) || !time.serviceName || !(start > now) || !isValidTimeZone(time.timeZone) || (time.staffKey && !key.test(time.staffKey))) return null;
  return { ...time, startIso: new Date(start).toISOString() };
}
const tidy = (times: TicketTime[], waitAt: string): SiteTicket => {
  const sorted = [...times].sort((a, b) => a.startIso.localeCompare(b.startIso));
  return { times: sorted, waitAt: sorted.some((time) => time.id === waitAt) ? waitAt : "" };
};
// A time that has passed, or anything odd, is dropped.
export function restoreTicket(raw: string | null, now: number): SiteTicket {
  try {
    const saved = JSON.parse(raw || "null") as { times?: unknown; waitAt?: unknown } | null;
    const times = (Array.isArray(saved?.times) ? saved.times : []).slice(0, maxTicketTimes).map((row) => timeFrom(row, now)).filter((time): time is TicketTime => time !== null);
    return tidy(times, text(saved?.waitAt, 120));
  } catch { return emptyTicket; }
}
export const serializeTicket = (ticket: SiteTicket) => JSON.stringify(ticket);

export type AddResult = { ticket: SiteTicket; problem: string };
export function addTime(ticket: SiteTicket, time: Omit<TicketTime, "code">): AddResult {
  if (ticket.times.some((have) => have.serviceKey === time.serviceKey && have.startIso === time.startIso)) return { ticket, problem: "That time is already on your ticket." };
  if (ticket.times.length >= maxTicketTimes) return { ticket, problem: `A ticket holds up to ${maxTicketTimes} times. Please send these first.` };
  return { ticket: tidy([...ticket.times, { ...time, code: "" }], ticket.waitAt), problem: "" };
}
export const removeTime = (ticket: SiteTicket, id: string): SiteTicket => tidy(ticket.times.filter((time) => time.id !== id), ticket.waitAt);
export const keepAt = (ticket: SiteTicket, id: string): SiteTicket => tidy(ticket.times, id);
export const markSent = (ticket: SiteTicket, id: string, code: string): SiteTicket => tidy(ticket.times.map((time) => (time.id === id ? { ...time, code } : time)), ticket.waitAt);
// Changes when the ticket changes, but not when a request gets its code: asking for the time must not turn the same checkout into a new one.
export const ticketSignature = (ticket: SiteTicket) => [...ticket.times.map((time) => time.id), ticket.waitAt].join("|");

export const timeLabel = (time: TicketTime) => `${time.serviceName}, ${formatSlot(Date.parse(time.startIso), time.timeZone)}`;
export function dateStub(time: TicketTime): { month: string; day: string; hour: string } {
  const at = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: time.timeZone, ...options }).format(new Date(time.startIso));
  return { month: at({ month: "short" }), day: at({ day: "numeric" }), hour: `${at({ weekday: "short" })}, ${at({ hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` };
}

// What the business reads on both sides, so the order and the appointment can be matched by hand. The order names the request code; the request names the products.
export function orderNote(ticket: SiteTicket, waiting: boolean, note: string): string {
  if (ticket.times.length === 0) return note;
  const name = (time: TicketTime) => `${timeLabel(time)}${time.code ? ` (${time.code})` : ""}`;
  const keep = waiting ? ticket.times.find((time) => time.id === ticket.waitAt) : undefined;
  const rest = ticket.times.filter((time) => time !== keep);
  return [keep ? `KEEP FOR THE APPOINTMENT: ${name(keep)}` : "", rest.length ? `Also asked for: ${rest.map(name).join("; ")}` : "", note.trim()].filter(Boolean).join("\n").slice(0, 2000);
}
export function requestNote(ticket: SiteTicket, time: TicketTime, waiting: boolean, lines: { name: string; quantity: number }[], note: string): string {
  // eslint-disable-next-line no-control-regex
  const plain = (value: string) => value.replace(/[<>\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const items = lines.map((line) => `${line.quantity} x ${plain(line.name)}`).join(", ");
  const about = !items ? "" : waiting && ticket.waitAt === time.id ? `Wants to pick up their shop order at this appointment: ${items}` : `On the same ticket as a shop order: ${items}`;
  // The visitor's own words are never cut; the list of products is.
  return [about.slice(0, Math.max(0, 999 - note.trim().length)), note.trim()].filter(Boolean).join("\n");
}
