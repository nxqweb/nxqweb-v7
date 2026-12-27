// Talking to Google Calendar: the exact requests and how to read the answers. Pure (no network, no environment, no logging); index.ts does the sending.
// Written 2026-12-27 from developers.google.com/workspace/calendar (freebusy.query, calendars.insert, events) and the OAuth web server guide. Never tried against the real Google.
//
// Why plain requests and not Google's tools for AI agents: from 2027-02-01 Google wants a tool that "is or is driven by an AI Agent" to use its own MCP servers
// (workspace.google.com/terms/ai-tools, read 2026-12-27). This is ordinary syncing on a timer. No AI starts it, steers it or sees what comes back: the assistant is never told a busy time.
// Keep it that way. If the assistant should ever look into a calendar by itself, read that page again first.
import type { Range } from "./busy.ts";

export type Request = { method: "GET" | "POST" | "PUT" | "DELETE"; url: string; headers: Record<string, string>; body?: string };
export type Settings = { clientId: string; clientSecret: string; returnUrl: string };
// The two smallest permissions that do the job: WHEN somebody is busy (never what it is), and calendars this app made itself (never the person's own ones).
export const BUSY_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
export const OWN_SCOPE = "https://www.googleapis.com/auth/calendar.app.created";
export const OWN_NAME = "Terium bookings";
const API = "https://www.googleapis.com/calendar/v3";
const form = { "Content-Type": "application/x-www-form-urlencoded" };
const withKey = (token: string) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" });
type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");

// ---- sign-in
export function signInUrl(settings: Settings, state: string, challenge: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  // offline + consent: Google only hands out a lasting sign-in when it asks the person for permission.
  for (const [key, value] of Object.entries({ client_id: settings.clientId, redirect_uri: settings.returnUrl, response_type: "code", scope: `${BUSY_SCOPE} ${OWN_SCOPE}`, access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256" })) url.searchParams.set(key, value);
  return url.toString();
}
const token = (values: Record<string, string>): Request => ({ method: "POST", url: "https://oauth2.googleapis.com/token", headers: form, body: new URLSearchParams(values).toString() });
export const exchangeCode = (s: Settings, code: string, verifier: string) => token({ client_id: s.clientId, client_secret: s.clientSecret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: s.returnUrl });
export const refreshToken = (s: Settings, refresh: string) => token({ client_id: s.clientId, client_secret: s.clientSecret, refresh_token: refresh, grant_type: "refresh_token" });
export const revokeToken = (refresh: string): Request => ({ method: "POST", url: "https://oauth2.googleapis.com/revoke", headers: form, body: new URLSearchParams({ token: refresh }).toString() });
export function readTokens(body: unknown): { access: string; refresh: string; busyAllowed: boolean; ownAllowed: boolean } {
  const data = rec(body); const scopes = text(data.scope, 4000).split(" ");
  return { access: text(data.access_token, 4000), refresh: text(data.refresh_token, 2048), busyAllowed: scopes.includes(BUSY_SCOPE), ownAllowed: scopes.includes(OWN_SCOPE) };
}

// ---- busy times of the person's main calendar, in pieces of 60 days (Google does not say how long one question may be)
const PIECE = 60 * 86_400_000;
export function busyRequests(access: string, range: Range): Request[] {
  const out: Request[] = [];
  for (let from = range.from; from < range.to; from += PIECE) {
    out.push({ method: "POST", url: `${API}/freeBusy`, headers: withKey(access), body: JSON.stringify({ timeMin: new Date(from).toISOString(), timeMax: new Date(Math.min(from + PIECE, range.to)).toISOString(), items: [{ id: "primary" }] }) });
  }
  return out;
}
// null: Google answered, but not with this calendar's times. That must never be read as "free all day".
export function readBusy(body: unknown): { from: number; to: number }[] | null {
  const calendars = rec(rec(body).calendars); const mine = rec(calendars.primary ?? Object.values(calendars)[0]);
  if (!Array.isArray(mine.busy) || list(mine.errors).length > 0) return null;
  return mine.busy.map((row) => ({ from: Date.parse(text(rec(row).start, 40)), to: Date.parse(text(rec(row).end, 40)) })).filter((t) => Number.isFinite(t.from) && Number.isFinite(t.to));
}

// ---- our own calendar in their account
export type Outgoing = { id: string; title: string; starts_at: string; ends_at: string; mark: string };
export const createOwn = (access: string, zone: string): Request => ({ method: "POST", url: `${API}/calendars`, headers: withKey(access), body: JSON.stringify({ summary: OWN_NAME, description: "Your appointments from Terium. Changes made here do not go back.", timeZone: zone }) });
export const readOwnId = (body: unknown) => { const id = text(rec(body).id, 300); return /^[^\s/?#]{3,300}$/.test(id) ? id : null; };
// Google wants event ids from the letters a to v and digits; a uuid without its dashes fits, so writing the same time twice can never make two events.
const eventId = (id: string) => `t${id.replace(/-/g, "").toLowerCase()}`;
const events = (calendar: string) => `${API}/calendars/${encodeURIComponent(calendar)}/events`;
const eventBody = (item: Outgoing) => JSON.stringify({ id: eventId(item.id), status: "confirmed", summary: item.title.slice(0, 160), start: { dateTime: new Date(item.starts_at).toISOString() }, end: { dateTime: new Date(item.ends_at).toISOString() }, visibility: "private" });
export const insertEvent = (access: string, calendar: string, item: Outgoing): Request => ({ method: "POST", url: `${events(calendar)}?sendUpdates=none`, headers: withKey(access), body: eventBody(item) });
export const replaceEvent = (access: string, calendar: string, item: Outgoing): Request => ({ method: "PUT", url: `${events(calendar)}/${eventId(item.id)}?sendUpdates=none`, headers: withKey(access), body: eventBody(item) });
export const removeEvent = (access: string, calendar: string, id: string): Request => ({ method: "DELETE", url: `${events(calendar)}/${eventId(id)}?sendUpdates=none`, headers: withKey(access) });

// invalid_grant: the person took the permission back, or the sign-in ran out. Only signing in again helps.
export function problemOf(status: number, body: unknown): "sign_in_again" | "refused" | "unreachable" {
  const error = rec(body).error; const code = typeof error === "string" ? error : "";
  if (code === "invalid_grant" || status === 401) return "sign_in_again";
  if (status === 403) { const reasons = list(rec(error).errors).map((row) => text(rec(row).reason, 60)); return reasons.some((reason) => /limit|quota/i.test(reason)) ? "unreachable" : "sign_in_again"; }
  return status === 429 || status >= 500 ? "unreachable" : "refused";
}
