// "Who to ask": customers whose confirmed appointment has ended and who were not asked for a review yet. Pure rules only: no database call and no sending.
// The client sends the message from their OWN phone or mail app; the portal only opens it with the words filled in.
// Fair-review rules (Google's contribution policy, checked 2026-12-22): everybody gets the same words and the same link, nobody is asked how the visit went first, and a person can only be
// left out for one of three neutral reasons. Never add a rating, a mood or an "unhappy" choice here.
import { buildReviewTexts } from "./reviewCard.ts";

export type AskChannel = "email" | "text" | "in_person";
export type LeaveOutReason = "no_show" | "do_not_contact" | "not_a_customer";
export type ReviewAsk = { appointmentId: string; name: string; email: string; phone: string; serviceName: string; endedAt: string; timezone: string };
export type RecentAsk = { appointmentId: string; name: string; outcome: "asked" | "left_out"; reason: LeaveOutReason | null; channel: AskChannel | null };
export type ReviewAsksState = { available: boolean; reviewUrl: string; businessName: string; people: ReviewAsk[]; recent: RecentAsk[]; askedLast30Days: number };
export type ReviewAskMark = { outcome: "asked"; channel: AskChannel } | { outcome: "left_out"; reason: LeaveOutReason } | null;
export type ReviewAsksApi = { load: () => Promise<ReviewAsksState>; mark: (appointmentId: string, mark: ReviewAskMark) => Promise<ReviewAsksState> };

export const leaveOutReasons: { value: LeaveOutReason; label: string }[] = [
  { value: "no_show", label: "Did not show up" },
  { value: "do_not_contact", label: "Asked not to be contacted" },
  { value: "not_a_customer", label: "Not a real customer (test or spam)" },
];
const channels: AskChannel[] = ["email", "text", "in_person"];

const text = (value: unknown, max = 200) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const rows = (value: unknown) => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row)) : []);

// One plain address only. Anything that could add a second recipient or a header to a mail link is refused.
export function askEmail(value: unknown): string {
  const email = text(value, 254);
  return /^[a-z0-9._%+'-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email) ? email : "";
}
export function askPhone(value: unknown): string {
  const raw = text(value, 40);
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || /[a-z]/i.test(raw)) return "";
  return `${raw.startsWith("+") ? "+" : ""}${digits}`;
}

export function reviewAsksFromRow(value: unknown): ReviewAsksState {
  const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const reviewUrl = text(source.review_url, 500);
  return {
    available: source.available === true,
    reviewUrl: /^https:\/\//i.test(reviewUrl) ? reviewUrl : "",
    businessName: text(source.business_name, 80),
    people: rows(source.people).map((row) => ({
      appointmentId: text(row.appointment_id, 64), name: text(row.name, 120) || "Customer", email: askEmail(row.email), phone: askPhone(row.phone),
      serviceName: text(row.service_name, 120), endedAt: text(row.ended_at, 40), timezone: text(row.timezone, 60) || "UTC",
    })).filter((person) => person.appointmentId !== ""),
    recent: rows(source.recent).map((row): RecentAsk => ({
      appointmentId: text(row.appointment_id, 64), name: text(row.name, 120) || "Customer", outcome: row.outcome === "left_out" ? "left_out" : "asked",
      reason: leaveOutReasons.find((item) => item.value === row.reason)?.value ?? null, channel: channels.find((item) => item === row.channel) ?? null,
    })).filter((row) => row.appointmentId !== ""),
    askedLast30Days: typeof source.asked_last_30_days === "number" && source.asked_last_30_days > 0 ? Math.floor(source.asked_last_30_days) : 0,
  };
}

const firstName = (name: string) => { const first = name.split(" ")[0] ?? ""; return name !== "Customer" && /^[\p{L}][\p{L}'’-]{1,30}$/u.test(first) ? first : ""; };

// The same words for everybody; only the first name changes.
export function askMessage(person: Pick<ReviewAsk, "name">, businessName: string, reviewUrl: string) {
  const base = buildReviewTexts(businessName, reviewUrl);
  const first = firstName(person.name);
  return {
    sms: `${first ? `Hi ${first}! ` : ""}${base.smsText}`,
    subject: base.emailSubject,
    body: `${base.emailBody.replace(/^Hi,/, first ? `Hi ${first},` : "Hi,")}\n\nIf you would rather not get messages like this, just reply and tell us.`,
  };
}
export function mailtoLink(email: string, subject: string, body: string): string {
  const to = askEmail(email);
  return to ? `mailto:${encodeURIComponent(to).replace("%40", "@")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : "";
}
// "?&body=" is the form both iPhone and Android open with the words filled in.
export function smsLink(phone: string, body: string): string {
  const to = askPhone(phone);
  return to ? `sms:${to}?&body=${encodeURIComponent(body)}` : "";
}

export function visitLabel(person: Pick<ReviewAsk, "endedAt" | "serviceName" | "timezone">): string {
  const when = new Date(person.endedAt);
  let day = "";
  if (!Number.isNaN(when.getTime())) {
    try { day = when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: person.timezone }); }
    catch { day = when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }); }
  }
  return [person.serviceName, day].filter(Boolean).join(", ") || "Past appointment";
}
export function recentLabel(row: RecentAsk): string {
  if (row.outcome === "left_out") return `Left out: ${(leaveOutReasons.find((item) => item.value === row.reason)?.label ?? "no reason saved").toLowerCase()}`;
  return row.channel === "email" ? "Asked by email" : row.channel === "text" ? "Asked by text" : "Asked in person";
}
export function friendlyAskError(message: string | null | undefined): string {
  const value = String(message ?? "");
  if (/Client workspace not found/i.test(value)) return "We could not find your workspace. Please sign in again.";
  if (/That customer was not found/i.test(value)) return "That appointment changed or was removed. Reload the page to see the current list.";
  return "We could not save that right now. Nothing was changed. Please try again in a moment.";
}
