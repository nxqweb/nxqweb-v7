// The "Connect Google" card on /client/google: the words the client agrees to, and how to read the answers of the google-business function (still a draft, docs/drafts/functions/google-business).
// Pure rules only. The texts are versioned: the function refuses any other version, so changing the words means changing the version in both places (scripts/test-google-page.mjs checks this).
import { hoursForPeople } from "../../supabase/functions/_shared/local-seo.mjs";

export type GoogleProfileApi = (body: Record<string, unknown>) => Promise<unknown>;
export type GoogleField = "hours" | "phone" | "website" | "description";
const fieldNames: Record<GoogleField, string> = { hours: "Opening hours", phone: "Phone number", website: "Website", description: "Description" };
const isField = (value: unknown): value is GoogleField => typeof value === "string" && Object.hasOwn(fieldNames, value);

export const connectConsentVersion = "google-connect-1";
export const autopilotConsentVersion = "google-autopilot-1";
export const connectConsent = "I own or manage this Google Business Profile. This website service may read it, and may change its opening hours, phone number, website and description when I press Send.";
export const autopilotConsent = "When I save new details here, send them to my Google profile without asking each time. It only replaces details that were the same as here before, and I get a message about every change.";
export const connectFacts = [
  "A Google Business Profile is free. Google charges nothing for it.",
  "You stay the owner of your profile, and you can disconnect here at any time.",
  "Nobody can promise you a higher place on Google. This only keeps your details right.",
] as const;
export const thirdPartyNoticeUrl = "https://support.google.com/business/answer/7353941";

const object = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const rows = (value: unknown) => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown, max = 300) => (typeof value === "string" ? value.trim().slice(0, max) : "");
export const answerReason = (value: unknown) => { const answer = object(value); return answer.ok === true ? "" : text(answer.reason, 40) || "broken"; };

export type LogLine = { key: string; at: string; text: string };
export type GoogleStatus = { connected: boolean; needsReconnect: boolean; locationChosen: boolean; autopilot: boolean; log: LogLine[] };
const logWords: Record<string, string> = { connected: "Google connected", location_chosen: "Business chosen", autopilot_on: "Autopilot turned on", autopilot_off: "Autopilot turned off", needs_reconnect: "Google asked for a new sign-in", disconnected: "Google disconnected" };
export function readStatus(value: unknown): GoogleStatus {
  const answer = object(value);
  return {
    connected: answer.connected === true, needsReconnect: answer.needs_reconnect === true, locationChosen: answer.location_chosen === true, autopilot: answer.autopilot === true,
    log: rows(answer.log).map((row, index) => {
      const names = (Array.isArray(row.fields) ? row.fields : []).filter(isField).map((field) => fieldNames[field].toLowerCase()).join(", ");
      const words = row.kind === "sent" ? `Sent to Google${row.by === "autopilot" ? " by autopilot" : ""}: ${names}` : row.kind === "needs_ok" ? `Waiting for your OK: ${names}` : logWords[text(row.kind, 40)] ?? "";
      return { key: `${index}-${text(row.at, 40)}`, at: text(row.at, 40), text: words };
    }).filter((line) => line.text !== ""),
  };
}

export type LocationChoice = { id: string; label: string };
export const readLocations = (value: unknown): LocationChoice[] => rows(object(value).locations).map((row) => ({ id: text(row.id, 80), label: [text(row.title, 120), text(row.place, 120)].filter(Boolean).join(", ") })).filter((row) => row.id !== "" && row.label !== "");

export type CompareRow = { field: GoogleField; label: string; state: "same" | "different" | "nothing_to_send"; ours: string; google: string; mark: string };
export type Compare = { title: string; sameName: boolean; mapsUrl: string; reviewUrl: string; googleChanged: boolean; waiting: boolean; rows: CompareRow[] };
const show = (value: unknown) => (Array.isArray(value) ? hoursForPeople(value).map((row) => `${row.day}: ${row.text}`).join("\n") : text(value, 800));
const https = (value: unknown) => { const link = text(value, 500); return /^https:\/\//i.test(link) ? link : ""; };
export function readCompare(value: unknown): Compare {
  const answer = object(value);
  return {
    title: text(answer.title, 120), sameName: answer.same_name === true, mapsUrl: https(answer.maps_url), reviewUrl: https(answer.review_url), googleChanged: answer.google_changed === true, waiting: answer.waiting === true,
    rows: rows(answer.rows).flatMap((row): CompareRow[] => (isField(row.field) && /^[0-9a-f]{64}$/.test(text(row.mark, 64))
      ? [{ field: row.field, label: fieldNames[row.field], state: row.state === "same" ? "same" : row.state === "different" ? "different" : "nothing_to_send", ours: show(row.ours), google: show(row.google), mark: text(row.mark, 64) }] : [])),
  };
}

const reasons: Record<string, string> = {
  off: "Connecting Google is not open yet.",
  not_ready: "Google has not opened this for us yet. Use the copy buttons above for now.",
  sign_in: "Please sign in again.",
  client_not_allowed: "Your account cannot use this right now.",
  consent_needed: "Tick the box first.",
  sign_in_expired: "That Google sign-in ran out or was already used. Press Connect Google to try again.",
  sign_in_cancelled: "You did not finish at Google, so nothing was connected.",
  permission_missing: "The box for your Business Profile was not ticked at Google, so nothing was connected. Try again and tick it.",
  needs_reconnect: "Google no longer accepts the saved sign-in. Please connect again.",
  reconnect_first: "Please connect Google again.",
  not_connected: "Google is not connected.",
  choose_location: "Choose which business this is first.",
  details_missing: "Save your business details above first.",
  location_taken: "That business is already connected to another account here. Message us if that is wrong.",
  gone: "Google could not find that business any more. Choose it again.",
  no_access: "This Google account cannot open that business. Sign in with the account that owns or manages it.",
  busy: "Google is busy. Please try again in a minute.",
  google_down: "Google did not answer. Nothing was changed. Please try again in a minute.",
  refused: "Google did not accept those details. Nothing was changed.",
  unsure: "Google did not answer in time, so we can't tell if it went through. Check again in a minute.",
  changed_since: "Something changed since you looked. Here is the newest version. Please check it and send again.",
  google_changed: "Google suggests its own change to your profile. Accept or reject it on Google first.",
};
export const reasonText = (reason: string) => (Object.hasOwn(reasons, reason) ? reasons[reason] : "That did not work right now. Please try again in a moment.");

// Google sends the client back to /client/google?state=...&code=... (or &error=... after Cancel). Anything else is not an answer from Google.
export type GoogleReturn = { code: string; state: string };
export function readReturn(search: string): GoogleReturn | null {
  const params = new URLSearchParams(search);
  const state = params.get("state") ?? "";
  return /^[0-9a-f]{64}$/.test(state) && (params.has("code") || params.has("error")) ? { code: (params.get("code") ?? "").slice(0, 2048), state } : null;
}
export const isGoogleSignIn = (value: unknown): value is string => typeof value === "string" && value.startsWith("https://accounts.google.com/");
