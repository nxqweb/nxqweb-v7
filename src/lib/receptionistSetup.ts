// The setup steps of the Receptionist tab: what the assistant is for, when the business is open, what it stays away from, and which calendar. Plain functions, no React and no database.
// The same limits as draft 60 (client_save_my_receptionist_setup), so the database never has to say no.
import { isValidTimeZone } from "./bookingTime.ts";

export type Purpose = "bookings" | "questions";
export const PURPOSES: { key: Purpose; label: string; help: string }[] = [
  { key: "bookings", label: "Take appointment wishes", help: "It asks which day and time, and puts the wish on your calendar. You say yes or no." },
  { key: "questions", label: "Answer questions about my business", help: "Only from what you wrote down. It never gives a price." },
];
export const isPurpose = (value: unknown): value is Purpose => PURPOSES.some((purpose) => purpose.key === value);

export type OpenHours = { d: number; from: string; to: string }; // d: 0 is Sunday
export type SetupInput = { purposes: Purpose[]; openHours: OpenHours[] | null; timeZone: string; passOnWhenClosed: boolean; avoidTopics: string[]; done: boolean };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function readOpenHours(value: unknown): OpenHours[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap((row): OpenHours[] => {
    const h = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    return Number.isInteger(h.d) && Number(h.d) >= 0 && Number(h.d) <= 6 && TIME.test(String(h.from)) && (TIME.test(String(h.to)) || h.to === "24:00") ? [{ d: Number(h.d), from: String(h.from), to: String(h.to) }] : [];
  });
}

// One line per weekday, Monday first. A second opening on the same day (after a lunch break) has its own two times.
export type DayForm = { d: number; label: string; open: boolean; from: string; to: string; from2: string; to2: string };
const LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
export function daysOf(hours: OpenHours[] | null): DayForm[] {
  return WEEK.map((d) => {
    // Nothing told yet: Monday to Friday, nine to five, as a start to change.
    if (!hours) return { d, label: LABELS[d], open: d >= 1 && d <= 5, from: "09:00", to: "17:00", from2: "", to2: "" };
    const rows = hours.filter((h) => h.d === d).sort((a, b) => a.from.localeCompare(b.from));
    const shown = (time: string | undefined, other: string) => (time === undefined ? other : time === "24:00" ? "23:59" : time);
    return { d, label: LABELS[d], open: rows.length > 0, from: shown(rows[0]?.from, "09:00"), to: shown(rows[0]?.to, "17:00"), from2: shown(rows[1]?.from, ""), to2: shown(rows[1]?.to, "") };
  });
}
export function hoursOf(days: DayForm[]): { hours: OpenHours[]; problem: string } {
  const hours: OpenHours[] = [];
  const no = (problem: string) => ({ hours: [], problem });
  for (const day of days.filter((item) => item.open)) {
    if (!TIME.test(day.from) || !TIME.test(day.to)) return no(`Fill in both times for ${day.label}.`);
    if (day.to <= day.from) return no(`On ${day.label} the closing time must be after the opening time.`);
    // The last minute of the day stands for midnight: a time box cannot say 24:00.
    const end = (time: string) => (time === "23:59" ? "24:00" : time);
    hours.push({ d: day.d, from: day.from, to: end(day.to) });
    if (!day.from2 && !day.to2) continue;
    if (!TIME.test(day.from2) || !TIME.test(day.to2)) return no(`Fill in both times after the break for ${day.label}, or leave both empty.`);
    if (day.from2 < day.to || day.to2 <= day.from2) return no(`On ${day.label} the times after the break must come after the first ones.`);
    hours.push({ d: day.d, from: day.from2, to: end(day.to2) });
  }
  return { hours, problem: "" };
}

export const TOPIC_LIMITS = { count: 10, length: 80 } as const;
export function readTopics(text: string): { topics: string[]; problem: string } {
  const topics = [...new Map(text.split("\n").map((line) => line.trim().replace(/\s+/g, " ")).filter(Boolean).map((line) => [line.toLowerCase(), line])).values()];
  if (topics.length > TOPIC_LIMITS.count) return { topics: [], problem: `Use at most ${TOPIC_LIMITS.count} topics.` };
  if (topics.some((topic) => topic.length > TOPIC_LIMITS.length)) return { topics: [], problem: `Keep each topic under ${TOPIC_LIMITS.length} characters.` };
  return { topics, problem: "" };
}

export function deviceZone(): string { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } }
export function zoneChoices(current: string): string[] {
  const all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set([...all, deviceZone(), current])].filter((zone) => zone && isValidTimeZone(zone)).sort();
}

// What the assistant will do, in plain words, for the last step.
export function setupSummary(input: Pick<SetupInput, "purposes" | "openHours" | "passOnWhenClosed" | "avoidTopics">, handoffNumber: string): string[] {
  const books = input.purposes.includes("bookings"); const answers = input.purposes.includes("questions");
  return [
    "It says right away that it is an AI, and takes a message from everyone.",
    books ? "It writes down the day and time a caller would like. You confirm it." : "It does not take appointment wishes.",
    answers ? "It answers questions from what you wrote down, and never gives a price." : "It does not answer questions. It takes a message instead.",
    ...(input.avoidTopics.length ? [`It stays away from: ${input.avoidTopics.join(", ")}.`] : []),
    !handoffNumber ? "Nobody is rung, because there is no number for a person yet." : input.openHours && !input.passOnWhenClosed ? "It rings a person when it has to, but only while you are open." : "It rings a person when it has to, at any hour.",
  ];
}
