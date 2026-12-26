// Talking to Google's Business Profile APIs: the exact requests, and how to read and compare the answers. Pure (no network, no environment, no logging); index.ts does the sending.
// Checked 2026-12-22 against developers.google.com/my-business (Business Information v1, Account Management v1, policies) and the OAuth web server guide. Never tried against the real Google.

export type Fields = "hours" | "phone" | "website" | "description";
export const FIELDS: Fields[] = ["hours", "phone", "website", "description"];
export type HoursRow = { weekday: number; start: string; end: string };
export type Facts = { name: string; phone: string; website: string; description: string; byAppointment: boolean; hours: HoursRow[] };
export type Request = { method: "GET" | "POST" | "PATCH"; url: string; headers: Record<string, string>; body?: string };
export type Settings = { clientId: string; clientSecret: string; returnUrl: string };

export const SCOPE = "https://www.googleapis.com/auth/business.manage";
const ACCOUNTS = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
const INFO = "https://mybusinessbusinessinformation.googleapis.com/v1";
const LOCATION = /^locations\/[0-9]{1,30}$/;
const form = { "Content-Type": "application/x-www-form-urlencoded" };
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
type Raw = Record<string, unknown>;
const raw = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(raw) : []);
const text = (value: unknown, max = 2000) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

// ---- sign-in
export function signInUrl(settings: Settings, state: string, challenge: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  // offline + consent: Google only hands out a lasting sign-in when it asks the person for permission.
  for (const [key, value] of Object.entries({ client_id: settings.clientId, redirect_uri: settings.returnUrl, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state, code_challenge: challenge, code_challenge_method: "S256" })) url.searchParams.set(key, value);
  return url.toString();
}
const token = (values: Record<string, string>): Request => ({ method: "POST", url: "https://oauth2.googleapis.com/token", headers: form, body: new URLSearchParams(values).toString() });
export const exchangeCode = (settings: Settings, code: string, verifier: string) => token({ client_id: settings.clientId, client_secret: settings.clientSecret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: settings.returnUrl });
export const refreshToken = (settings: Settings, refresh: string) => token({ client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: refresh, grant_type: "refresh_token" });
export const revokeToken = (refresh: string): Request => ({ method: "POST", url: "https://oauth2.googleapis.com/revoke", headers: form, body: new URLSearchParams({ token: refresh }).toString() });
export function readTokens(body: unknown): { access: string; refresh: string; allowed: boolean } {
  const data = raw(body);
  return { access: text(data.access_token, 4000), refresh: text(data.refresh_token, 2048), allowed: text(data.scope, 4000).split(" ").includes(SCOPE) };
}

// ---- accounts and locations
export const listAccounts = (access: string): Request => ({ method: "GET", url: `${ACCOUNTS}?pageSize=20`, headers: bearer(access) });
export const accountNames = (body: unknown) => list(raw(body).accounts).map((account) => text(account.name, 80)).filter((name) => /^accounts\/[0-9]{1,30}$/.test(name));
export const listLocations = (access: string, account: string): Request => ({ method: "GET", url: `${INFO}/${account}/locations?readMask=${encodeURIComponent("name,title,storefrontAddress")}&pageSize=100`, headers: bearer(access) });
export type LocationChoice = { id: string; title: string; place: string };
export const locationChoices = (body: unknown): LocationChoice[] => list(raw(body).locations).map((row) => {
  const address = raw(row.storefrontAddress);
  return { id: text(row.name, 80), title: text(row.title, 120) || "Unnamed business", place: [text(address.locality, 80), text(address.administrativeArea, 80)].filter(Boolean).join(", ") };
}).filter((row) => LOCATION.test(row.id));

export const READ_MASK = "name,title,phoneNumbers,websiteUri,regularHours,profile,metadata";
export const getLocation = (access: string, id: string): Request => ({ method: "GET", url: `${INFO}/${checked(id)}?readMask=${encodeURIComponent(READ_MASK)}`, headers: bearer(access) });
function checked(id: string) { if (!LOCATION.test(id)) throw new Error("bad location"); return id; }

// ---- hours. Google keeps periods that may run past midnight; ours stop at midnight. Both become the same list of rows here.
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const DAY = 1440; const WEEK = 7 * DAY;
const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0); // Google leaves zeros out

export function hoursFromGoogle(value: unknown): HoursRow[] {
  const rows: HoursRow[] = [];
  for (const period of list(raw(value).periods)) {
    const open = DAYS.indexOf(text(period.openDay, 12)); const close = DAYS.indexOf(text(period.closeDay, 12));
    if (open < 0 || close < 0) continue;
    let from = open * DAY + whole(raw(period.openTime).hours) * 60 + whole(raw(period.openTime).minutes);
    let until = close * DAY + whole(raw(period.closeTime).hours) * 60 + whole(raw(period.closeTime).minutes);
    if (until <= from) until += WEEK;
    while (from < until) {
      const midnight = (Math.floor(from / DAY) + 1) * DAY; const end = Math.min(until, midnight);
      rows.push({ weekday: Math.floor(from / DAY) % 7, start: clock(from % DAY), end: end === midnight ? "24:00" : clock(end % DAY) });
      from = end;
    }
  }
  return sortHours(rows);
}
const sortHours = (rows: HoursRow[]) => [...new Map(rows.map((row) => [`${row.weekday} ${row.start} ${row.end}`, { weekday: row.weekday, start: row.start, end: row.end }])).values()].sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));

export function hoursForGoogle(hours: HoursRow[]) {
  const rows = sortHours(hours);
  const used = new Set<HoursRow>();
  const early = (row: HoursRow) => (row.end === "24:00" && row.start !== "00:00" ? rows.find((next) => next.weekday === (row.weekday + 1) % 7 && next.start === "00:00" && next.end < "12:00") : undefined);
  for (const row of rows) { const next = early(row); if (next) used.add(next); }
  const time = (value: string) => ({ hours: Math.floor(minutesOf(value) / 60), minutes: minutesOf(value) % 60 });
  return { periods: rows.filter((row) => !used.has(row)).map((row) => {
    const next = early(row);
    return { openDay: DAYS[row.weekday], openTime: time(row.start), closeDay: DAYS[next ? next.weekday : row.weekday], closeTime: time(next ? next.end : row.end) };
  }) };
}

// ---- comparing. "key" is the value with harmless differences removed (spaces, phone punctuation, a trailing slash, a visit-tracking tag on the link).
const phoneKey = (value: string) => { const digits = value.replace(/\D/g, ""); return digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits; };
const linkKey = (value: string) => { try { const url = new URL(value); return `${url.protocol}//${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/, "")}`; } catch { return value.trim(); } };
const hoursKey = (hours: HoursRow[]) => sortHours(hours).map((row) => `${row.weekday} ${row.start}-${row.end}`).join("; ");
export type Side = { key: string; show: string | HoursRow[] };
export type Seen = { title: string; mapsUrl: string; reviewUrl: string; googleChanged: boolean; waiting: boolean; values: Record<Fields, Side>; otherPhones: string[] };
const googleLink = (value: unknown) => { const link = text(value, 500); try { const url = new URL(link); return url.protocol === "https:" && (url.hostname === "g.page" || /(^|\.)google\.[a-z.]{2,6}$/.test(url.hostname) || url.hostname.endsWith(".goo.gl")) ? url.toString() : ""; } catch { return ""; } };

export function readLocation(body: unknown): Seen {
  const data = raw(body); const meta = raw(data.metadata); const phones = raw(data.phoneNumbers);
  const phone = text(phones.primaryPhone, 40); const website = text(data.websiteUri, 500); const description = text(raw(data.profile).description, 2000); const hours = hoursFromGoogle(data.regularHours);
  return {
    title: text(data.title, 120), mapsUrl: googleLink(meta.mapsUri), reviewUrl: googleLink(meta.newReviewUri), googleChanged: meta.hasGoogleUpdated === true, waiting: meta.hasPendingEdits === true,
    otherPhones: (Array.isArray(phones.additionalPhones) ? phones.additionalPhones : []).map((value) => text(value, 40)).filter(Boolean).slice(0, 5),
    values: { phone: { key: phoneKey(phone), show: phone }, website: { key: linkKey(website), show: website }, description: { key: description, show: description }, hours: { key: hoursKey(hours), show: hours } },
  };
}
export function ourValues(facts: Facts): Record<Fields, Side> {
  const description = text(facts.description, 750);
  // By appointment only: Google asks such a business to leave its hours empty, so we have nothing to send for them.
  const hours = facts.byAppointment ? [] : facts.hours;
  return { phone: { key: phoneKey(facts.phone), show: facts.phone }, website: { key: facts.website ? linkKey(facts.website) : "", show: facts.website }, description: { key: description, show: description }, hours: { key: hoursKey(hours), show: hours } };
}

// Only the named fields are ever in the request, and an empty value of ours is refused, so nothing on Google can be blanked by accident.
export function updateLocation(access: string, id: string, fields: Fields[], facts: Facts, seen: Seen, tryOnly: boolean): Request {
  const ours = ourValues(facts); const body: Raw = {}; const mask: string[] = [];
  for (const field of FIELDS.filter((name) => fields.includes(name))) {
    if (!ours[field].key) throw new Error("nothing to send");
    if (field === "phone") { body.phoneNumbers = { primaryPhone: facts.phone, additionalPhones: seen.otherPhones }; mask.push("phoneNumbers"); } // Google replaces both together, so the extra numbers are sent back unchanged
    if (field === "website") { body.websiteUri = facts.website; mask.push("websiteUri"); }
    if (field === "description") { body.profile = { description: ours.description.show }; mask.push("profile"); }
    if (field === "hours") { body.regularHours = hoursForGoogle(facts.hours); mask.push("regularHours"); }
  }
  if (!mask.length) throw new Error("nothing to send");
  return { method: "PATCH", url: `${INFO}/${checked(id)}?updateMask=${encodeURIComponent(mask.join(","))}&validateOnly=${tryOnly}`, headers: { ...bearer(access), "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// ---- what went wrong, in our own words. Google's message is never passed on.
export type Problem = "needs_reconnect" | "not_ready" | "no_access" | "busy" | "gone" | "refused" | "google_down";
export function problemOf(status: number, body: unknown): Problem {
  const top = raw(body); const error = raw(top.error); const details = list(error.details);
  if (top.error === "invalid_client" || top.error === "unauthorized_client" || top.error === "redirect_uri_mismatch") return "not_ready"; // our own setup is wrong, not the client's sign-in
  if (top.error === "invalid_grant" || top.error === "invalid_token" || status === 401) return "needs_reconnect";
  // Our own project is not approved yet, or an API is not switched on: Google answers with a limit of zero or SERVICE_DISABLED.
  if (details.some((item) => item.reason === "SERVICE_DISABLED" || String(raw(item.metadata).quota_limit_value ?? "") === "0")) return "not_ready";
  if (status === 403) return "no_access";
  if (status === 404) return "gone";
  if (status === 429) return "busy";
  return status >= 400 && status < 500 ? "refused" : "google_down";
}
