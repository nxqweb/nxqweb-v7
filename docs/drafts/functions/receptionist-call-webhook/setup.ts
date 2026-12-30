// What the business chose in the setup steps of its Receptionist tab (draft 60), turned into rules, facts and exact times for one call.
// Pure: no network, no environment, no logging. Everything the business typed stays DATA (facts); the rules are fixed sentences chosen here, so nobody can type a new rule.

export type OpenHours = { d: number; from: string; to: string }; // d: 0 is Sunday
export type CallSetup = { purposes: string[]; openHours: OpenHours[] | null; timeZone: string | null; openNow: boolean | null; avoidTopics: string[] };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

export function zoneWorks(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return true; } catch { return false; }
}

// null when the database is from before the setup steps: the call then runs with the fixed rules only, as before.
export function readSetup(started: Record<string, unknown>): CallSetup | null {
  if (!Array.isArray(started.purposes)) return null;
  const hours = Array.isArray(started.open_hours) ? started.open_hours.flatMap((row): OpenHours[] => {
    const h = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
    return Number.isInteger(h.d) && Number(h.d) >= 0 && Number(h.d) <= 6 && /^\d\d:\d\d$/.test(String(h.from)) && /^\d\d:\d\d$/.test(String(h.to)) ? [{ d: Number(h.d), from: String(h.from), to: String(h.to) }] : [];
  }) : null;
  return { purposes: strings(started.purposes), openHours: hours, timeZone: zoneWorks(started.time_zone) ? started.time_zone : null, openNow: typeof started.open_now === "boolean" ? started.open_now : null, avoidTopics: strings(started.avoid_topics).slice(0, 10) };
}

export const SETUP_RULES = Object.freeze({
  bookings: "If the caller wants an appointment, ask which day and what time they would like, say the business will confirm it, and pass on the exact date and time. Work out words like tomorrow or next Thursday from the current time you were given.",
  noBookings: "This business does not take appointments through you. If the caller wants one, take a message and do not ask for a day or a time.",
  noQuestions: "Do not answer questions about the business, even when you know the answer. Say you will pass the question on, and take a message.",
  avoid: "If the BUSINESS FACTS list topics that are not for the phone, do not talk about them at all. Say you cannot help with that here and offer to take a message.",
  closed: "The business is closed right now. Say so when it matters to the caller, and never promise an answer today.",
});
export function setupRules(setup: CallSetup): string[] {
  return [
    setup.purposes.includes("bookings") ? SETUP_RULES.bookings : SETUP_RULES.noBookings,
    ...(setup.purposes.includes("questions") ? [] : [SETUP_RULES.noQuestions]),
    ...(setup.avoidTopics.length ? [SETUP_RULES.avoid] : []),
    ...(setup.openNow === false ? [SETUP_RULES.closed] : []),
  ];
}

const plainTime = (value: string) => {
  if (value === "24:00") return "midnight";
  const [h, m] = value.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
export function setupFacts(setup: CallSetup): string[] {
  const facts: string[] = [];
  if (setup.openHours) {
    const days = [1, 2, 3, 4, 5, 6, 0].map((day) => {
      const rows = setup.openHours!.filter((h) => h.d === day);
      return `${DAYS[day]} ${rows.length ? rows.map((h) => (h.from === "00:00" && h.to === "24:00" ? "all day" : `${plainTime(h.from)} to ${plainTime(h.to)}`)).join(" and ") : "closed"}`;
    });
    facts.push(`Opening hours: ${days.join("; ")}.`);
  }
  if (setup.avoidTopics.length) facts.push(`Topics that are not for the phone: ${setup.avoidTopics.join("; ")}.`);
  return facts;
}

// "It is now Monday, January 4, 2027 at 2:05 PM (UTC-08:00)." Without it an assistant cannot know what "tomorrow" means.
export function momentLine(at: Date, zone: string | null): string {
  const timeZone = zone ?? "UTC";
  const words = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at).replace(/\u202f/g, " ");
  return `It is now ${words} where the business is (UTC${offsetOf(at.getTime(), timeZone)}).`;
}

function shownAsUtc(ms: number, timeZone: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).map((part) => [part.type, Number(part.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
}
function offsetOf(ms: number, timeZone: string): string {
  const minutes = Math.round((shownAsUtc(ms, timeZone) - Math.floor(ms / 1000) * 1000) / 60_000); const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}

// The time a caller asked for, as an exact moment. A time with an offset is exact already. One without it means the clock on the business's wall, never the server's.
// null: not a time we can be sure of (the words are then kept in the message instead).
export function wishedTime(value: string | null, zone: string | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec((value ?? "").trim());
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const same = new Date(wall);
  if (same.getUTCDate() !== +m[3] || same.getUTCHours() !== +m[4] || same.getUTCMinutes() !== +m[5]) return null; // February 30 and the like
  if (m[7]) { const exact = Date.parse(value!.trim().replace(/([+-]\d{2})(\d{2})$/, "$1:$2")); return Number.isNaN(exact) ? null : new Date(exact).toISOString(); }
  if (!zone) return null;
  let guess = wall;
  for (let i = 0; i < 3; i += 1) guess -= shownAsUtc(guess, zone) - wall;
  return shownAsUtc(guess, zone) === wall ? new Date(guess).toISOString() : null; // null: the hour the clocks skip
}
