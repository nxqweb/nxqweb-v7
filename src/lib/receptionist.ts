// Logic for the client's Receptionist tab (the AI receptionist, plan: docs/AI_RECEPTIONIST_PLAN.md). Plain functions, no React, so a test can check every rule.
// The tab is HIDDEN until draft 60 is applied (the one switch is src/lib/receptionistConfig.ts). It never places a call and never talks to a phone provider.
import type { CalendarConnector } from "./calendarConnections";
import type { OpenHours, Purpose, SetupInput } from "./receptionistSetup";
import type { CalendarData, CalendarEventInput, ClientNote } from "./receptionistTab";

export type ReceptionistSettings = {
  exists: boolean;          // false until the owner has set the receptionist up for this business
  ownerAllowed: boolean;    // only the owner can allow it and set the minute cap
  enabled: boolean;
  greetingName: string;
  handoffNumber: string;    // "+" and digits, or empty
  urgentKeywords: string[];
  monthlyMinuteCap: number; // 0 means "not set by the owner yet"
  perCallSeconds: number;
  businessLine: string;       // the number customers dial, so the assistant never passes a call back to it
  askFor: AskKey[];
  minuteLimit: number | null; // the business's own lower limit; null means "use all my minutes"
  retentionDays: number;
  blockSpam: boolean;
  // the setup steps (receptionistSetup.ts)
  purposes: Purpose[]; openHours: OpenHours[] | null; timeZone: string; passOnWhenClosed: boolean; avoidTopics: string[]; setupDone: boolean;
};
export type ReceptionistUsage = { minutesUsed: number; monthlyMinuteCap: number; planMinutes: number; callsThisMonth: number };
export type ReceptionistCall = {
  id: string; startedAt: string; status: "active" | "finished" | "blocked" | "unknown_end"; outcome: string | null;
  durationSeconds: number | null; billedMinutes: number | null; summary: string | null; hasLead: boolean; hasBookingRequest: boolean;
  blockedReason: string; callerName: string; callerPhone: string; message: string; urgency: string; done: boolean; loopStopped: boolean; callerBlocked: boolean; callerHidden: boolean;
};
export type ReceptionistState = { settings: ReceptionistSettings; usage: ReceptionistUsage; calls: ReceptionistCall[] };
export type SettingsInput = { enabled: boolean | null; greetingName: string | null; handoffNumber: string | null; urgentKeywords: string[] | null };
export type OptionsInput = { businessLine: string; askFor: AskKey[]; minuteLimit: number | null; retentionDays: number; blockSpam: boolean };
export type CallFilter = "all" | "todo" | "messages" | "bookings" | "blocked";
export type CallQuery = { filter: CallFilter; search: string; before: string | null };
export type SaveAnswer = { ok: boolean; reason?: string };
export interface ReceptionistGateway {
  load(): Promise<ReceptionistState>;
  save(input: SettingsInput): Promise<SaveAnswer>;
  saveOptions(input: OptionsInput): Promise<SaveAnswer>;
  saveSetup(input: SetupInput): Promise<SaveAnswer>;
  calls(query: CallQuery): Promise<ReceptionistCall[]>;
  markDone(callId: string, done: boolean): Promise<void>;
  blockCaller(callId: string, blocked: boolean): Promise<SaveAnswer>;
  notes(): Promise<ClientNote[]>;
  saveNote(input: { id: string | null; body: string; pinned: boolean }): Promise<void>;
  deleteNote(id: string): Promise<void>;
  calendar(fromIso: string, toIso: string): Promise<CalendarData>;
  saveEvent(input: CalendarEventInput): Promise<void>;
  deleteEvent(id: string): Promise<void>;
  // null while the calendar link is not switched on (receptionistConfig.ts); since() is null when there is no link.
  // null while connecting other calendars is not switched on (receptionistConfig.ts).
  calendars: CalendarConnector | null;
  calendarLink: null | { since(): Promise<string | null>; create(): Promise<string>; end(): Promise<void> };
}

// The same fixed list as the database and the assistant's own rules (ASK_FOR in the webhook): nothing here can make it ask for card numbers or passwords.
export const ASK_CHOICES = [
  { key: "address", label: "Address" }, { key: "email", label: "Email" }, { key: "best_time", label: "Best time to call back" },
  { key: "how_heard", label: "How they heard about you" }, { key: "order_number", label: "Order number" }, { key: "party_size", label: "How many people" },
] as const;
export type AskKey = (typeof ASK_CHOICES)[number]["key"];
export const isAskKey = (value: unknown): value is AskKey => ASK_CHOICES.some((choice) => choice.key === value);
export const RETENTION_CHOICES = [30, 60, 90] as const;
export const CALLS_PER_PAGE = 25;

export const RECEPTIONIST_LIMITS = { greetingName: 80, keywords: 20, keywordLength: 40 } as const;
export const emptyReceptionistState: ReceptionistState = {
  settings: { exists: false, ownerAllowed: false, enabled: false, greetingName: "", handoffNumber: "", urgentKeywords: [], monthlyMinuteCap: 0, perCallSeconds: 300, businessLine: "", askFor: [], minuteLimit: null, retentionDays: 90, blockSpam: true,
    purposes: ["bookings", "questions"], openHours: null, timeZone: "", passOnWhenClosed: true, avoidTopics: [], setupDone: false },
  usage: { minutesUsed: 0, monthlyMinuteCap: 0, planMinutes: 0, callsThisMonth: 0 },
  calls: [],
};

// The exact opening the AI says (kept in step with the draft webhook's openingScript; a test compares them). The AI-and-recording line cannot be switched off.
export const DISCLOSURE_PREFIX = "Hello, this is an AI assistant";
export function greetingPreview(greetingName: string): string {
  const name = greetingName.trim() || "this business";
  return `${DISCLOSURE_PREFIX} answering for ${name}. This call may be recorded or transcribed. How can I help you today?`;
}

// Turns what a person types into "+" and digits: "(555) 123-4567" in a US business becomes +15551234567. Returns "" when it cannot be a real number.
export function normalizePhone(input: string): string {
  const raw = input.trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  let candidate: string;
  if (raw.startsWith("+")) candidate = `+${digits}`;
  else if (digits.length === 10) candidate = `+1${digits}`;
  else if (digits.length === 11 && digits.startsWith("1")) candidate = `+${digits}`;
  else return "";
  return /^\+[1-9][0-9]{6,14}$/.test(candidate) ? candidate : "";
}

// +15551234567 reads as (555) 123-4567; a number from another country stays as it is.
export function formatPhone(number: string): string {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(number);
  return us ? `(${us[1]}) ${us[2]}-${us[3]}` : number;
}

export function parseKeywords(text: string): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const word = part.trim().replace(/\s+/g, " ");
    if (!word) continue;
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key); out.push(word);
  }
  return out;
}

// Returns a list of plain-language problems (empty when fine). Same limits as the database, so the database never has to say no.
export function checkSettingsInput(input: { greetingName: string; handoffNumber: string; keywords: string[] }): string[] {
  const problems: string[] = [];
  if (input.greetingName.trim().length > RECEPTIONIST_LIMITS.greetingName) problems.push(`The business name the assistant says must be ${RECEPTIONIST_LIMITS.greetingName} characters or fewer.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(input.greetingName)) problems.push("The business name cannot contain control characters.");
  if (input.handoffNumber.trim() && !normalizePhone(input.handoffNumber)) problems.push("The number to forward calls to does not look like a phone number. Use digits, for example (555) 123-4567, or start with + and your country code.");
  if (input.keywords.length > RECEPTIONIST_LIMITS.keywords) problems.push(`Use at most ${RECEPTIONIST_LIMITS.keywords} urgent words.`);
  if (input.keywords.some((word) => word.length > RECEPTIONIST_LIMITS.keywordLength)) problems.push(`Each urgent word must be ${RECEPTIONIST_LIMITS.keywordLength} characters or fewer.`);
  return problems;
}

export const OUTCOME_LABELS: Record<string, string> = {
  lead_created: "Took a message", booking_requested: "Booking requested", handed_off: "Passed to a person",
  message_left: "Message left", no_answer: "No details given", error: "Something went wrong",
};
const BLOCKED_LABELS: Record<string, string> = {
  spam_likely: "Spam, not answered", caller_blocked: "Blocked caller", caller_rate_limited: "Too many calls from one number",
  busy: "All lines were busy", minute_cap_reached: "No minutes left",
};
export function outcomeLabel(call: Pick<ReceptionistCall, "status" | "outcome"> & { blockedReason?: string }): string {
  if (call.status === "active") return "In progress";
  if (call.status === "blocked") return (call.blockedReason && BLOCKED_LABELS[call.blockedReason]) || "Not answered";
  if (call.status === "unknown_end") return "Ended unexpectedly";
  return (call.outcome && OUTCOME_LABELS[call.outcome]) || "Finished";
}
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "";
  const minutes = Math.floor(seconds / 60); const rest = Math.round(seconds % 60);
  return minutes > 0 ? `${minutes} min ${rest} sec` : `${rest} sec`;
}

export type UsageView = { label: string; percent: number; level: "ok" | "warn" | "full" | "unset" };
export function usageView(usage: ReceptionistUsage): UsageView {
  if (usage.monthlyMinuteCap <= 0) return { label: "No minutes have been set for you yet.", percent: 0, level: "unset" };
  const percent = Math.max(0, Math.min(100, Math.round((usage.minutesUsed / usage.monthlyMinuteCap) * 100)));
  const label = `${usage.minutesUsed} of ${usage.monthlyMinuteCap} minutes used this month`;
  return { label, percent, level: percent >= 100 ? "full" : percent >= 80 ? "warn" : "ok" };
}

// One plain sentence for the top of the page.
export function statusSentence(settings: ReceptionistSettings, usage: ReceptionistUsage): string {
  if (!settings.exists) return "Your phone assistant has not been set up for your business yet. Your Terium team sets it up with you.";
  if (!settings.ownerAllowed || settings.monthlyMinuteCap <= 0) return "Your phone assistant is waiting for your Terium team to switch it on for your business.";
  if (!settings.enabled) return "Your phone assistant is off. Callers get your normal phone service.";
  if (usage.monthlyMinuteCap > 0 && usage.minutesUsed >= usage.monthlyMinuteCap) return "Your phone assistant used all of this month's minutes. It has stopped answering until next month, or until your team adds minutes.";
  return "Your phone assistant is on. It says it is an AI, answers only from what you wrote down, and takes a message.";
}
export const canTurnOn = (settings: ReceptionistSettings) => settings.exists && settings.ownerAllowed && settings.monthlyMinuteCap > 0;

const REASONS: Record<string, string> = {
  handoff_number_loops: "That number rings the assistant again, so callers would go round in circles. Use a different number, such as a mobile phone.",
  business_line_invalid: "Your business number does not look right. Use digits or start with + and your country code.",
  minute_limit_invalid: "Your own limit must be a whole number from 1 to 99999, or empty.",
  retention_invalid: "Choose 30, 60 or 90 days.",
  open_hours_invalid: "One of the opening hours does not look right. Check that each day closes after it opens.",
  time_zone_invalid: "Choose your time zone, so the hours are right.",
  avoid_topics_invalid: "Use at most 10 topics, each under 80 characters.",
  purposes_invalid: "One of those choices cannot be used.",
  ask_for_invalid: "One of those questions cannot be used.",
  caller_hidden: "This caller hid their number. Blocking it would block everyone who hides their number.",
  too_many_blocked: "You have blocked 1000 callers already. Unblock some first.",
  not_set_up_by_owner: "Your phone assistant has not been set up for your business yet.",
  handoff_number_invalid: "That forwarding number does not look right. Use digits or start with + and your country code.",
  owner_has_not_allowed_it: "Your Terium team has not switched this on for your business yet, so it cannot be turned on from here.",
};
export function friendlyReceptionistError(failure: unknown): string {
  if (typeof failure === "string" && REASONS[failure]) return REASONS[failure];
  return "That did not work. Please try again in a moment.";
}

export function checkOptionsInput(input: { businessLine: string; handoffNumber: string; minuteLimit: string }): string[] {
  const problems: string[] = [];
  const line = normalizePhone(input.businessLine);
  if (input.businessLine.trim() && !line) problems.push(REASONS.business_line_invalid);
  if (line && line === normalizePhone(input.handoffNumber)) problems.push(REASONS.handoff_number_loops);
  if (input.minuteLimit.trim() && !/^[1-9][0-9]{0,4}$/.test(input.minuteLimit.trim())) problems.push(REASONS.minute_limit_invalid);
  return problems;
}
// Whole minutes left this month, with a plain guess of when they run out at the pace so far (only once there is enough to go on: 5 days and 10 minutes).
export function paceSentence(usage: ReceptionistUsage, now: Date): string {
  if (usage.monthlyMinuteCap <= 0) return "";
  const left = Math.max(0, usage.monthlyMinuteCap - usage.minutesUsed);
  if (left === 0) return "No minutes left this month. Calls go to your own number until next month.";
  const day = now.getUTCDate(); const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  if (day < 5 || usage.minutesUsed < 10) return `${left} minutes left this month.`;
  const lastDay = Math.ceil((usage.monthlyMinuteCap / usage.minutesUsed) * day);
  return lastDay < days ? `${left} minutes left. At this pace they run out around day ${lastDay} of the month.` : `${left} minutes left. At this pace they last the whole month.`;
}
