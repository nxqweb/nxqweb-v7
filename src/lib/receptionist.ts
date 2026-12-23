// Logic for the client "My calls" page (the AI receptionist, plan: docs/AI_RECEPTIONIST_PLAN.md). Plain functions, no React, so a test can check every rule.
// The page is HIDDEN until migration 306 is applied (the one switch is src/lib/receptionistConfig.ts). It never places a call and never talks to a phone provider.

export type ReceptionistSettings = {
  exists: boolean;          // false until the owner has set the receptionist up for this business
  ownerAllowed: boolean;    // only the owner can allow it and set the minute cap
  enabled: boolean;
  greetingName: string;
  handoffNumber: string;    // "+" and digits, or empty
  urgentKeywords: string[];
  monthlyMinuteCap: number; // 0 means "not set by the owner yet"
  perCallSeconds: number;
};
export type ReceptionistUsage = { minutesUsed: number; monthlyMinuteCap: number; callsThisMonth: number };
export type ReceptionistCall = {
  id: string; startedAt: string; status: "active" | "finished" | "blocked" | "unknown_end"; outcome: string | null;
  durationSeconds: number | null; billedMinutes: number | null; summary: string | null; hasLead: boolean; hasBookingRequest: boolean;
};
export type ReceptionistState = { settings: ReceptionistSettings; usage: ReceptionistUsage; calls: ReceptionistCall[] };
export type SettingsInput = { enabled: boolean | null; greetingName: string | null; handoffNumber: string | null; urgentKeywords: string[] | null };
export interface ReceptionistGateway {
  load(): Promise<ReceptionistState>;
  save(input: SettingsInput): Promise<{ ok: boolean; reason?: string }>;
}

export const RECEPTIONIST_LIMITS = { greetingName: 80, keywords: 20, keywordLength: 40 } as const;
export const emptyReceptionistState: ReceptionistState = {
  settings: { exists: false, ownerAllowed: false, enabled: false, greetingName: "", handoffNumber: "", urgentKeywords: [], monthlyMinuteCap: 0, perCallSeconds: 300 },
  usage: { minutesUsed: 0, monthlyMinuteCap: 0, callsThisMonth: 0 },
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
export function outcomeLabel(call: Pick<ReceptionistCall, "status" | "outcome">): string {
  if (call.status === "active") return "In progress";
  if (call.status === "blocked") return "Not answered";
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
  not_set_up_by_owner: "Your phone assistant has not been set up for your business yet.",
  handoff_number_invalid: "That forwarding number does not look right. Use digits or start with + and your country code.",
  owner_has_not_allowed_it: "Your Terium team has not switched this on for your business yet, so it cannot be turned on from here.",
};
export function friendlyReceptionistError(failure: unknown): string {
  if (typeof failure === "string" && REASONS[failure]) return REASONS[failure];
  return "That did not work. Please try again in a moment.";
}
