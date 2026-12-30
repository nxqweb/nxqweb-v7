// Connecting the calendar a business already uses, so times that are busy there cannot be booked here. Words, steps and rules for the page; no React and no database.
// The server side is the draft function docs/drafts/functions/calendar-connect/ with draft 84. AGREED_VERSION must be the same in both: new words need a new version.
export const AGREED_VERSION = "calendar-connect-1";
export type CalendarSource = "google" | "apple" | "outlook";
export type CalendarConnection = { source: CalendarSource; kind: "link" | "account"; status: "new" | "ok" | "failing" | "stopped"; problem: string; lastOkAt: string | null; busyCount: number };
export type ConnectAnswer = { ok: boolean; reason?: string; url?: string };
export interface CalendarConnector {
  googleSignIn: boolean; // false until our Google keys are in; the private link works without them
  list(): Promise<CalendarConnection[]>;
  connectLink(link: string, timeZone: string): Promise<ConnectAnswer>;
  startGoogle(): Promise<ConnectAnswer>;
  finishGoogle(code: string, state: string): Promise<ConnectAnswer>;
  look(): Promise<ConnectAnswer>;
  remove(source: CalendarSource): Promise<ConnectAnswer>;
}

export const CALENDAR_NAMES: Record<CalendarSource, string> = { google: "Google Calendar", apple: "Apple Calendar", outlook: "Outlook" };
// How to find the private link. Checked 2026-12-27 against Google's own help page and a current guide for Apple and Outlook.
export const LINK_STEPS: Record<CalendarSource, { steps: string[]; note: string }> = {
  google: {
    steps: ["On a computer, open Google Calendar, then the gear, then Settings.", "On the left, under \"Settings for my calendars\", click your calendar.", "Go to \"Integrate calendar\" and copy the \"Secret address in iCal format\"."],
    note: "Can't find it? A work account may have it switched off. Ask whoever runs your Google account.",
  },
  apple: {
    steps: ["On an iPhone, open Calendar and tap Calendars at the bottom.", "Tap the i next to your calendar and turn on Public Calendar.", "Tap Share Link and copy it."],
    note: "Anyone who has this link can see everything in that calendar, titles too. Keep it to yourself.",
  },
  outlook: {
    steps: ["Open Outlook on the web, then the gear, then Calendar, then Shared calendars.", "Under \"Publish a calendar\", choose your calendar and \"Can view when I'm busy\", then Publish.", "Copy the ICS link, not the HTML one."],
    note: "Can't find it? A work account may have it switched off. Ask whoever runs your Outlook.",
  },
};
export const AGREE_WORDS = "I may share this calendar. Terium reads only when I am busy, never what it is or who with, and keeps it until I disconnect.";
export const AGREE_GOOGLE = "With a Google sign-in, Terium also makes one calendar called \"Terium bookings\" and writes my appointments there, without my customers' names.";

const REASONS: Record<string, string> = {
  agree_first: "Tick the box first, so we know it is fine to read this calendar.",
  link_missing: "Paste the link first.",
  link_unknown: "That is not a private calendar link from Google, Apple or Outlook. Follow the steps above and copy the whole link.",
  link_is_web_page: "That link opens a web page, not the calendar itself. Follow the steps above to find the right one.",
  link_is_public: "That is the public address. Copy the one called \"Secret address in iCal format\", right below it.",
  link_gone: "That link does not open. Copy it once more, or make a new one in your calendar.",
  link_unreachable: "Your calendar did not answer just now. Try again in a minute.",
  link_not_a_calendar: "There is no calendar behind that link. Copy it once more.",
  link_too_big: "That calendar holds too much to read. Use a calendar with fewer old events.",
  google_not_ready: "The Google sign-in is not ready yet. The private link works the same for blocking times.",
  google_down: "Google did not answer just now. Try again in a minute.",
  sign_in_expired: "That took too long, or the sign-in was already used. Start once more.",
  sign_in_cancelled: "You stopped at Google, so nothing was connected.",
  permission_missing: "Both boxes on Google's page need a tick. Nothing was connected. Start once more.",
  just_looked: "We looked a moment ago. Try again in a minute.",
  off: "Connecting a calendar is not switched on yet.",
};
export const calendarProblem = (reason: string | undefined) => (reason && REASONS[reason]) || "That did not work. Please try again in a moment.";

export function connectionSentence(connection: CalendarConnection, nowMs: number): { tone: "good" | "warn"; text: string } {
  const name = CALENDAR_NAMES[connection.source];
  if (connection.status === "stopped") {
    return { tone: "warn", text: connection.problem === "sign_in_again" ? `${name} no longer lets us in. Connect it again.` : `We can no longer read ${name}. New things there do not block bookings here until you connect it again.` };
  }
  const minutes = connection.lastOkAt ? Math.max(0, Math.round((nowMs - Date.parse(connection.lastOkAt)) / 60_000)) : null;
  const when = minutes === null ? "not yet" : minutes < 2 ? "just now" : minutes < 60 ? `${minutes} minutes ago` : minutes < 2880 ? `${Math.round(minutes / 60)} hours ago` : `${Math.round(minutes / 1440)} days ago`;
  if (connection.status === "failing") return { tone: "warn", text: `${name} does not answer right now. Last read: ${when}. The busy times we know stay blocked, and we keep trying.` };
  return { tone: "good", text: `${name} is connected. Last read: ${when}. ${connection.busyCount} busy ${connection.busyCount === 1 ? "time" : "times"} in the next six months.` };
}

const SOURCES = ["google", "apple", "outlook"] as const; const STATES = ["new", "ok", "failing", "stopped"] as const;
export function readConnections(value: unknown): CalendarConnection[] {
  return (Array.isArray(value) ? value : []).flatMap((item): CalendarConnection[] => {
    const row = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const source = SOURCES.find((known) => known === row.source);
    return source ? [{ source, kind: row.kind === "account" ? "account" : "link", status: STATES.find((known) => known === row.status) ?? "new", problem: typeof row.problem === "string" ? row.problem : "", lastOkAt: typeof row.last_ok_at === "string" ? row.last_ok_at : null, busyCount: typeof row.busy_count === "number" ? row.busy_count : 0 }] : [];
  });
}
// Coming back from Google's sign-in page. Null when this is an ordinary visit.
export function readGoogleReturn(search: string): { code: string; state: string } | null {
  const params = new URLSearchParams(search); const state = params.get("state") ?? "";
  return /^[0-9a-f]{64}$/.test(state) && (params.has("code") || params.has("error")) ? { code: params.get("code") ?? "", state } : null;
}
