// Everything Web Link works out by itself: what is late, what arrives when, the three weeks ahead, the words. No imports and no clock of its own, so scripts/test-web-link.mjs can check it.
// The names are the ones the database sends (docs/drafts/migrations/92_web_link.sql). What somebody may see is decided there, never here.
export type LinkSide = "runner" | "partner" | "supplier" | "viewer";
export type LinkKind = "material" | "work" | "deadline";
export type SeenBy = "job" | "runner" | "own";
export type MaterialStatus = "needed" | "ordered" | "making" | "on_the_way" | "on_site" | "used" | "returned";
export type WorkStatus = "planned" | "here" | "waiting" | "done";
type Mine = { note?: string | null; cost?: number | null };
export type LinkMaterial = Mine & { id: string; company: string; mine: boolean; bring: boolean; name: string; amount: string | null; needed_by: string | null; promised_for: string | null; status: MaterialStatus; left_from: string | null; left_at: string | null; miles: number | null; arrives_at: string | null; arrives_guess: boolean; spot: string | null; version: number; seen_by?: SeenBy; supplier_id?: string | null; holds_up?: string | null; first_promised?: string | null; came?: LinkDelivery[] };
export type LinkWork = Mine & { id: string; company: string; mine: boolean; seen_by: SeenBy; name: string; people: number | null; starts_on: string | null; ends_on: string | null; status: WorkStatus; waits_for: string | null; after_id: string | null; due_id: string | null; done_at?: string | null; version: number };
export type LinkDeadline = Mine & { id: string; company: string | null; mine: boolean; seen_by: SeenBy; name: string; due_on: string; done_on: string | null; first_due?: string | null; after_id: string | null; version: number };
/** "Running late", said on purpose by a company. was: the days as they were before. company is null when the name is not for us. */
export type LinkLate = { kind: LinkKind; item_id: string; mine: boolean; was: Record<string, string | null>; day_open: boolean; why: string | null; said_at: string; company: string | null; for_us: boolean; got: boolean; got_by: string[] };
/** Something came and somebody signed for it. Everything from company on is only there for the companies it is about and the one running the job. */
export type LinkDelivery = { id: string; came_at: string; got: string | null; more_comes: boolean; rest_on: string | null; company?: string | null; mine?: boolean; signed_name?: string; signed_at?: string; ticket?: string | null; promised_on?: string | null; needed_on?: string | null; short?: boolean; damaged?: boolean; wrong?: boolean; words?: string | null; answer?: string | null; answer_agrees?: boolean | null; answered_name?: string | null; answered_at?: string | null; settled_name?: string | null; settled_at?: string | null };
/** A question, or a change to what was agreed. mine: we sent it. for_us: we are asked. */
export type LinkAsk = { id: string; kind: "question" | "change"; number: number; mine: boolean; for_us: boolean; from: string | null; to: string | null; shared: boolean; title: string; words: string | null; answer_by: string | null; cost: number | null; days: number | null; asked_name: string; asked_at: string; status: "open" | "answered" | "yes" | "no" | "back" | "dropped"; answer: string | null; answered_name: string | null; answered_at: string | null; about: { kind: LinkKind; id: string; name: string } | null };
/** Something to put right. mine: we gave it. for_us: we fix it (both at once on our own list). talk: what each side said, oldest first; by says which side. passed_on: where we handed it on to. */
export type LinkFixStatus = "open" | "fixed" | "not_ours" | "checked" | "back" | "dropped";
export type LinkFixTalk = { says: "fixed" | "not_ours" | "checked" | "again" | "back" | "day" | "note"; by: "from" | "to"; name?: string; at: string; words?: string; day?: string };
export type LinkFix = { id: string; number: number; mine: boolean; for_us: boolean; from: string | null; to: string | null; private: boolean; title: string; place: string | null; words: string | null; due_on: string | null; urgent: boolean; asked_name: string; asked_at: string; status: LinkFixStatus; talk: LinkFixTalk[]; version: number; about: { kind: LinkKind; id: string; name: string } | null; passed_on?: { id: string; to: string | null; status: LinkFixStatus }[]; passed_from?: string };
/** One page of the daily log. hurt and safety are only there for our own pages and for the company running the job, seen_by for our own and for the company running the job, version only for our own. */
export type LinkSky = "clear" | "cloudy" | "rain" | "storm" | "snow" | "wind" | "heat" | "cold";
export type LinkDay = { id: string; day: string; company: string | null; mine: boolean; sky: LinkSky | null; temperature: string | null; people: number | null; done: string | null; held_up: string | null; hours_lost: number | null; visitors: string | null; written_name: string | null; signed_name: string | null; signed_at: string | null; added: { name: string | null; at: string; words: string }[]; hurt?: boolean; safety?: string | null; seen_by?: SeenBy; version?: number };
export type LinkDays = { older: boolean; pages: LinkDay[] };
/** The daily log of one week in numbers. people and hours_lost are added up over companies and days. */
export type LinkWeek = { monday: string; days: number; pages: number; people: number; hours_lost: number };
export type LinkCompany = { id: string; name: string; side: LinkSide; mine: boolean; ask?: boolean; does?: string | null; status?: "invited" | "active"; contact_name?: string | null; contact_phone?: string | null; ours?: boolean; invite?: { id: string; email: string; expires_at: string } | null };
export type LinkJobHead = { id: string; name: string; place: string | null; starts_on: string | null; ends_on: string | null; status: "planned" | "running" | "done"; done_at?: string | null };
export type LinkJob = { job: LinkJobHead & { version: number }; seat: { id: string; side: LinkSide; company_id: string; lead: boolean }; companies: LinkCompany[]; materials: LinkMaterial[]; work: LinkWork[]; deadlines: LinkDeadline[]; late: LinkLate[]; asks: LinkAsk[]; fixes: LinkFix[] };
export type LinkJobRow = LinkJobHead & { side: LinkSide; runner: string | null; late_news: number; asks: number; fixes: number };
export type LinkPerson = { id: string; name: string; role: "lead" | "member" };
export type LinkMe = { on: boolean; plan_news?: boolean; me?: LinkPerson; company?: { id: string; name: string; trade: string | null; jobs_allowed: number; jobs_running: number } | null; people?: LinkPerson[]; invited?: { id: string; name: string; email: string; role: "lead" | "member"; expires_at: string }[] };
export type LinkEvent = { id: number; at: string; company: string | null; person: string | null; mine: boolean; kind: "job" | "company" | LinkKind; item_id: string | null; what: "added" | "changed" | "removed" | "invited" | "joined" | "left" | "late" | "came" | "unsigned"; name: string; changes: { field: string; from?: unknown; to?: unknown }[] };

// ---- Words ----
export const sideWords: Record<LinkSide, { label: string; you: string; can: string }> = {
  runner: { label: "Runs the job", you: "You run this job", can: "Sees everything that is shared and decides who is on the job." },
  partner: { label: "Partner", you: "You are a partner", can: "Sees what is shared with the job. Adds its own materials, crews and dates." },
  supplier: { label: "Supplier", you: "You are a supplier", can: "Sees only the materials it brings, and says when they arrive. Can ask and answer questions, and put right what is on the fix list." },
  viewer: { label: "Looks only", you: "You can look at it", can: "Sees the job and the shared dates. Can answer questions, say yes to a change and put things on the fix list. For a client or an inspector." },
};
export const materialWords: Record<MaterialStatus, string> = { needed: "Needed", ordered: "Ordered", making: "Being made or packed", on_the_way: "On the way", on_site: "On site", used: "Used", returned: "Sent back" };
export const workWords: Record<WorkStatus, string> = { planned: "Planned", here: "Working now", waiting: "Waiting", done: "Done" };
export const jobWords: Record<LinkJobHead["status"], string> = { planned: "Planned", running: "Running", done: "Done" };
/** A job with a first day still to come is not running yet, whatever was picked when it was typed in. */
export const jobState = (job: Pick<LinkJobHead, "status" | "starts_on">, today: string) => (job.status === "running" && job.starts_on && job.starts_on > today ? "Not started yet" : jobWords[job.status]);
/** Who may see a line, in the words of the company that owns it. The company running the job has nobody above it, so it gets two choices. */
export const seenByChoices = (side: LinkSide, runner: string): { value: SeenBy; label: string }[] => [
  { value: "job", label: "Shared with the job" }, ...(side === "runner" ? [] : [{ value: "runner" as const, label: `Only ${runner} and us` }]), { value: "own", label: "Only our company" },
];

// ---- Days. A date without a time is a plain day like 2027-03-01, the same day for everybody. ----
const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (when: Date) => `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`;
const noon = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d, 12); };
export const addDays = (day: string, days: number) => { const date = noon(day); date.setDate(date.getDate() + days); return dayOf(date); };
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / 86_400_000);
export function dayWords(day: string, today: string): string {
  const away = daysBetween(today, day);
  if (away === 0) return "today";
  if (away === 1) return "tomorrow";
  if (away === -1) return "yesterday";
  const date = noon(day);
  if (away > 1 && away < 7) return date.toLocaleDateString("en-US", { weekday: "long" });
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(date.getFullYear() === noon(today).getFullYear() ? {} : { year: "numeric" }) });
}
export const daysWords = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
export const timeWords = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const spanWords = (from: string | null, to: string | null, today: string) => (from && to ? (from === to ? dayWords(from, today) : `${dayWords(from, today)} to ${dayWords(to, today)}`) : from ? `from ${dayWords(from, today)}` : to ? `until ${dayWords(to, today)}` : "");
export const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// ---- On the road. Nobody and nothing is followed: a person types where it left and how far it is, the rest is worked out and called an estimate. ----
/** A loaded truck in town is slower than one on the highway. Rounded up to five minutes. */
export function guessArrival(leftAt: string, miles: number): string | null {
  const start = new Date(leftAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(miles) || miles < 0) return null;
  const speed = miles <= 20 ? 25 : miles <= 100 ? 40 : 50;
  const step = 5 * 60_000;
  return new Date(Math.ceil((start + (miles / speed) * 3_600_000) / step) * step).toISOString();
}
export function arrivalWords(m: Pick<LinkMaterial, "arrives_at" | "arrives_guess">, today: string): string {
  if (!m.arrives_at) return "";
  const day = dayOf(new Date(m.arrives_at));
  return `${m.arrives_guess ? "about " : ""}${timeWords(m.arrives_at)}${day === today ? " today" : `, ${dayWords(day, today)}`}${m.arrives_guess ? " (estimate)" : ""}`;
}

// ---- A job that is done: its plan stays as it is, and nothing in it is late any more. Questions, changes and the fix list go on. The database refuses the rest. ----
export const isDone = (job: Pick<LinkJob, "job">) => job.job.status === "done";
/** The day up to which the job is counted: today, or the day it was marked as done. */
export const countedTo = (job: Pick<LinkJob, "job">, today: string) => { const end = isDone(job) && job.job.done_at ? dayOf(new Date(job.job.done_at)) : today; return end < today ? end : today; };
/** What was never finished, for the moment before a job is marked as done. */
export function leftOpen(job: LinkJob): string {
  const n = (count: number, one: string, many: string) => (count ? `${count} ${count === 1 ? one : many}` : "");
  return [n(job.materials.filter((m) => !isHere(m)).length, "material that is not here", "materials that are not here"), n(job.work.filter((w) => w.status !== "done").length, "piece of work", "pieces of work"), n(job.deadlines.filter((d) => !d.done_on).length, "date", "dates"), n(job.materials.filter((m) => openProblem(m)).length, "problem with a delivery", "problems with deliveries")].filter(Boolean).join(", ");
}

// ---- What is late, and what is going to be ----
export type Tone = "late" | "risk" | "fine" | "done";
export const isHere = (m: Pick<LinkMaterial, "status">) => m.status === "on_site" || m.status === "used" || m.status === "returned";
/** told: the late message at the line says the same, so the card does not say it twice. */
export function materialTone(m: LinkMaterial, now: Date, news?: LinkLate): { tone: Tone; why: string; told?: boolean } {
  if (isHere(m)) return { tone: "done", why: "" };
  const today = dayOf(now);
  if (m.needed_by && m.needed_by < today) return { tone: "late", why: `Needed ${dayWords(m.needed_by, today)} and not here yet` };
  if (news?.day_open) return { tone: "risk", why: "Running late, the new day is not known yet", told: true };
  const comes = comesOn(m);
  if (m.needed_by && comes && comes > m.needed_by) return { tone: "risk", why: `Comes ${daysWords(daysBetween(m.needed_by, comes))} after it is needed` };
  if (m.status === "on_the_way" && m.arrives_at && now.getTime() - new Date(m.arrives_at).getTime() > 30 * 60_000) return { tone: "risk", why: `Should have been here at ${timeWords(m.arrives_at)}${dayOf(new Date(m.arrives_at)) === today ? "" : `, ${dayWords(dayOf(new Date(m.arrives_at)), today)}`}` };
  if (m.status !== "on_the_way" && m.promised_for && m.promised_for < today) return { tone: "risk", why: `Promised for ${dayWords(m.promised_for, today)} and not on the way yet` };
  if (m.status === "needed" && m.needed_by && daysBetween(today, m.needed_by) <= 3) return { tone: "risk", why: `Needed ${dayWords(m.needed_by, today)} and not ordered yet` };
  if (news && !m.needed_by) return { tone: "risk", why: "Later than first planned", told: true };
  return { tone: "fine", why: "" };
}
/** The day a material is expected: from the road once it is on the way, else the promised day. */
export const comesOn = (m: Pick<LinkMaterial, "status" | "arrives_at" | "promised_for">) => (m.status === "on_the_way" && m.arrives_at ? dayOf(new Date(m.arrives_at)) : m.promised_for);
const lastDay = (w: LinkWork) => w.ends_on ?? w.starts_on;
export function workTone(w: LinkWork, today: string, news?: LinkLate): { tone: Tone; why: string; told?: boolean } {
  if (w.status === "done") return { tone: "done", why: "" };
  const end = lastDay(w);
  if (end && end < today) return { tone: "late", why: `Was planned until ${dayWords(end, today)} and is not done` };
  if (news?.day_open) return { tone: "risk", why: "Running late, the new day is not known yet", told: true };
  if (w.status === "planned" && w.starts_on && w.starts_on < today) return { tone: "risk", why: `Should have started ${dayWords(w.starts_on, today)}` };
  return news ? { tone: "risk", why: "Later than first planned", told: true } : { tone: "fine", why: "" };
}
export const deadlineTone = (d: Pick<LinkDeadline, "due_on" | "done_on">, today: string): Tone => (d.done_on ? "done" : d.due_on < today ? "late" : daysBetween(today, d.due_on) <= 2 ? "risk" : "fine");
export function comesToday(m: LinkMaterial, today: string): boolean {
  if (isHere(m)) return false;
  return m.status === "on_the_way" && m.arrives_at ? dayOf(new Date(m.arrives_at)) === today : m.promised_for === today;
}

export const lateNews = (job: LinkJob, id: string) => job.late.find((news) => news.item_id === id);
export const isFinished = (kind: LinkKind, line: LinkMaterial | LinkWork | LinkDeadline) => (kind === "material" ? isHere(line as LinkMaterial) : kind === "work" ? (line as LinkWork).status === "done" : Boolean((line as LinkDeadline).done_on));

// ---- What a late thing holds up: the crew that waits for it, the work after that, the dates they have to be ready for. Counted in calendar days, and only from lines this company sees. ----
/** days: how much later than planned. null: it may have to wait, nobody can say how long yet. */
export type Held = { kind: "work" | "deadline"; id: string; name: string; company: string | null; mine: boolean; days: number | null };
const unsureDays = 14; // a delay nobody can count yet warns what comes within two weeks after, not the handover in three months
export type LateChain = { held: (kind: LinkKind, id: string) => Held[]; because: (id: string) => { days: number | null; cause: string; kind: LinkKind; id: string } | null };
export function lateChain(job: LinkJob, now: Date): LateChain {
  if (isDone(job)) return { held: () => [], because: () => null };
  const today = dayOf(now);
  const news = new Map(job.late.map((n) => [n.item_id, n]));
  const materials = new Map(job.materials.map((m) => [m.id, m])), work = new Map(job.work.map((w) => [w.id, w])), dates = new Map(job.deadlines.map((d) => [d.id, d]));
  const waiting = new Map<string, Set<string>>(); // a line, and the lines that wait for it
  const link = (before: string | null | undefined, after: string) => { if (before && before !== after) waiting.set(before, (waiting.get(before) ?? new Set()).add(after)); };
  for (const m of job.materials) link(m.id, m.holds_up ?? m.id);
  for (const w of job.work) { link(w.waits_for, w.id); link(w.after_id, w.id); link(w.id, w.due_id ?? w.id); }
  for (const d of job.deadlines) link(d.after_id, d.id);
  const worse = (a: number | null | undefined, b: number | null) => a === undefined || (a !== null && (b === null || b > a));
  const known = new Map<string, Held[]>(), same = new Map<string, Held[]>();

  // How many days later a waiting line gets when the line before it gets `by` days later. 0: it is not touched.
  function push(by: number | null, readyOn: string | null, after: LinkWork | LinkDeadline, isWork: boolean): number | null {
    const planned = isWork ? (after as LinkWork).starts_on : (after as LinkDeadline).due_on;
    if (by === null || !readyOn) return planned && readyOn && daysBetween(readyOn, planned) > unsureDays ? 0 : null;
    return planned ? Math.max(0, Math.min(by, daysBetween(planned, readyOn))) : null;
  }
  function walk(id: string): Held[] {
    const found = new Map<string, number | null>(); // line, days
    const todo: { id: string; days: number | null }[] = [];
    const add = (next: string, days: number | null) => { if (days !== 0 && next !== id && worse(found.get(next), days)) { found.set(next, days); todo.push({ id: next, days }); } };
    // One line and how much later it gets: what that does to the lines that wait for it.
    function pass(from: string, days: number | null) {
      const w = work.get(from), d = dates.get(from);
      const end = w ? lastDay(w) : d?.due_on ?? null;
      for (const next of waiting.get(from) ?? []) {
        const nextWork = work.get(next), nextDate = dates.get(next);
        if (nextWork && nextWork.status !== "done") add(next, nextWork.status === "here" ? null : push(days, end && addDays(end, (days ?? 0) + 1), nextWork, true));
        else if (nextDate && !nextDate.done_on) add(next, push(days, end && addDays(end, days ?? 0), nextDate, false));
      }
    }
    const m = materials.get(id), w = work.get(id), d = dates.get(id), said = news.get(id);
    if (m && !isHere(m)) {
      const planned = comesOn(m) ?? (m.needed_by && m.needed_by < today ? today : null);
      const comes = planned && planned < today ? today : planned;
      for (const next of waiting.get(id) ?? []) {
        const crew = work.get(next);
        if (!crew || crew.status === "done") continue;
        if (said?.day_open) add(next, push(null, comes ?? today, crew, true));
        else if (comes && crew.starts_on && comes > crew.starts_on) add(next, crew.status === "here" ? null : daysBetween(crew.starts_on, comes));
        else if (comes && !crew.starts_on && ["late", "risk"].includes(materialTone(m, now, said).tone)) add(next, null);
      }
    } else if ((w && w.status !== "done") || (d && !d.done_on)) {
      const end = w ? lastDay(w) : d!.due_on;
      if (said?.day_open) pass(id, null);
      else if (end) {
        // The days of this line may have been moved already, so its plan is taken back to where it was and the whole delay is counted from there.
        const was = said ? (w ? said.was.ends_on ?? said.was.starts_on : said.was.due_on) : null;
        const moved = was && end > was ? daysBetween(was, end) : 0, over = end < today ? daysBetween(end, today) : 0;
        if (moved + over > 0) for (const next of waiting.get(id) ?? []) {
          const nextWork = work.get(next), nextDate = dates.get(next), real = addDays(end, over);
          if (nextWork && nextWork.status !== "done") add(next, nextWork.status === "here" ? null : push(moved + over, addDays(real, 1), nextWork, true));
          else if (nextDate && !nextDate.done_on) add(next, push(moved + over, real, nextDate, false));
        }
      }
    }
    const start = `${m ? "" : id}|${[...found].join(";")}`, before = same.get(start); // a hundred deliveries for the same crew on the same day are worked out once
    if (before) return before;
    for (let steps = 0; todo.length && steps < 20000; steps += 1) { const { id: from, days } = todo.shift()!; if (found.get(from) === days) pass(from, days); }
    const list = [...found].map(([next, days]): Held => { const crew = work.get(next), date = dates.get(next); return crew ? { kind: "work", id: next, name: crew.name, company: crew.company, mine: crew.mine, days } : { kind: "deadline", id: next, name: date!.name, company: date!.company, mine: date!.mine, days }; })
      .sort((a, b) => Number(a.kind === "deadline") - Number(b.kind === "deadline") || (b.days ?? 9999) - (a.days ?? 9999)); // what comes first in the chain stays first
    same.set(start, list);
    return list;
  }
  const held: LateChain["held"] = (_kind, id) => { let list = known.get(id); if (!list) { list = walk(id); known.set(id, list); } return list; };
  let causes: Map<string, { days: number | null; cause: string; kind: LinkKind; id: string }> | null = null;
  return {
    held,
    because: (id) => {
      if (!causes) {
        causes = new Map();
        const all: [LinkKind, { id: string; name: string }][] = [...job.materials.map((x): [LinkKind, LinkMaterial] => ["material", x]), ...job.work.map((x): [LinkKind, LinkWork] => ["work", x]), ...job.deadlines.map((x): [LinkKind, LinkDeadline] => ["deadline", x])];
        for (const [kind, line] of all) if (waiting.has(line.id)) for (const h of held(kind, line.id)) if (worse(causes.get(h.id)?.days, h.days)) causes.set(h.id, { days: h.days, cause: line.name, kind, id: line.id });
      }
      return causes.get(id) ?? null;
    },
  };
}
export function heldWords(h: Held): string {
  const who = h.mine ? "your company" : h.company;
  return `${h.name}${who ? ` (${who})` : ""}: ${h.days === null ? (h.kind === "work" ? "may have to wait" : "may move") : h.kind === "work" ? `starts ${daysWords(h.days)} later` : `${daysWords(h.days)} past its date`}`;
}

// ---- "Running late" ----
/** Quick answers for somebody standing next to a truck. On the road it is about hours, else about days. */
export const onRoad = (kind: LinkKind, line: object) => kind === "material" && (line as LinkMaterial).status === "on_the_way";
export type LateForm = { arrives_at?: string; promised_for?: string; starts_on?: string; ends_on?: string; due_on?: string };
export function lateStart(kind: LinkKind, line: LinkMaterial | LinkWork | LinkDeadline, now: Date, later: { days?: number; minutes?: number }): LateForm {
  const today = dayOf(now), days = later.days ?? 0;
  const from = (day: string | null) => addDays(day && day > today ? day : today, days);
  if (onRoad(kind, line)) { const at = new Date((line as LinkMaterial).arrives_at ?? 0).getTime(); const when = new Date(Math.max(at, now.getTime()) + (later.minutes ?? 0) * 60_000); when.setDate(when.getDate() + days); return { arrives_at: localTime(when.toISOString()) }; }
  if (kind === "material") { const m = line as LinkMaterial; return { promised_for: from(m.promised_for ?? m.needed_by) }; }
  if (kind === "deadline") return { due_on: from((line as LinkDeadline).due_on) };
  const w = line as LinkWork, end = lastDay(w);
  const ends = w.ends_on || w.status === "here" ? { ends_on: from(end) } : {};
  if (w.status === "here" || !w.starts_on) return { ends_on: from(end) };
  // Not started yet: the whole block moves, as long as it was.
  const starts = from(w.starts_on);
  return { starts_on: starts, ...(w.ends_on ? { ends_on: addDays(starts, daysBetween(w.starts_on, w.ends_on)) } : ends) };
}
/** What goes to the database, or what is wrong. Empty days mean: late, and nobody knows the new day yet. */
export function lateDetails(line: LinkMaterial | LinkWork | LinkDeadline, form: LateForm, now: Date): { details: Record<string, unknown> } | { problem: string } {
  const today = dayOf(now), keys = Object.keys(form) as (keyof LateForm)[], typed = keys.filter((key) => form[key]);
  if (!typed.length) return { details: {} };
  if (typed.length < keys.length) return { problem: "Pick every day, or say that you don't know yet." };
  if (form.arrives_at) {
    const at = new Date(form.arrives_at), before = (line as LinkMaterial).arrives_at;
    if (at.getTime() < now.getTime() - 5 * 60_000) return { problem: "This time is over already. Pick a later one." };
    if (before && at.getTime() <= new Date(before).getTime()) return { problem: "This is not later than before. Pick a later time." };
    return { details: { arrives_at: at.toISOString(), arrives_guess: false } };
  }
  const old = line as unknown as Record<string, string | null>;
  if (typed.every((key) => old[key] && form[key]! <= old[key]!)) return { problem: "This is not later than before. Pick a later day." };
  if ((form.ends_on ?? form.starts_on ?? form.promised_for ?? form.due_on)! < today) return { problem: "This day is over already. Pick a later one." };
  if (form.starts_on && form.ends_on && form.ends_on < form.starts_on) return { problem: "The last day is before the first day." };
  return { details: Object.fromEntries(typed.map((key) => [key, form[key]])) };
}
/** What it would hold up, before anybody is told. */
export function ifLate(job: LinkJob, kind: LinkKind, line: LinkMaterial | LinkWork | LinkDeadline, details: Record<string, unknown>, now: Date): Held[] {
  const before = lateNews(job, line.id), old = line as unknown as Record<string, string | null>;
  const days = kind === "material" ? ["promised_for", "arrives_at"] : kind === "work" ? ["starts_on", "ends_on"] : ["due_on"];
  const news: LinkLate = { kind, item_id: line.id, mine: true, was: before?.was ?? Object.fromEntries(days.map((key) => [key, old[key]])), day_open: !Object.keys(details).length, why: null, said_at: "", company: null, for_us: true, got: false, got_by: [] };
  const swap = <T extends { id: string }>(list: T[]) => list.map((x) => (x.id === line.id ? { ...x, ...details } : x));
  return lateChain({ ...job, materials: swap(job.materials), work: swap(job.work), deadlines: swap(job.deadlines), late: [...job.late.filter((n) => n.item_id !== line.id), news] }, now).held(kind, line.id);
}
/** What has to come later too when a crew starts later: the same rule as in the database, said before anybody is told. */
export function neededLater(job: LinkJob, w: LinkWork, details: Record<string, unknown>): string[] {
  const starts = typeof details.starts_on === "string" ? details.starts_on : null;
  if (!starts || !w.starts_on || starts <= w.starts_on) return [];
  return job.materials.filter((m) => m.company === w.company && m.mine === w.mine && m.needed_by && !isHere(m) && (m.id === w.waits_for || m.holds_up === w.id)
    && !job.work.some((o) => o.id !== w.id && o.status !== "done" && (o.waits_for === m.id || o.id === m.holds_up) && (!o.starts_on || o.starts_on < starts))).map((m) => m.name);
}
/** One late message in words. */
export function lateWords(job: LinkJob, news: LinkLate, now: Date): { title: string; when: string } | null {
  const today = dayOf(now), list: { id: string; name: string }[] = news.kind === "material" ? job.materials : news.kind === "work" ? job.work : job.deadlines;
  const line = list.find((x) => x.id === news.item_id);
  if (!line) return null;
  const at = (iso: string) => arrivalWords({ arrives_at: iso, arrives_guess: false }, today);
  const was = news.was, m = line as LinkMaterial, w = line as LinkWork;
  const old = news.kind === "work" ? spanWords(was.starts_on, was.ends_on, today) : news.kind === "deadline" ? (was.due_on ? dayWords(was.due_on, today) : "") : was.arrives_at ? at(was.arrives_at) : was.promised_for ? dayWords(was.promised_for, today) : "";
  const fresh = news.kind === "work" ? spanWords(w.starts_on, w.ends_on, today) : news.kind === "deadline" ? dayWords((line as LinkDeadline).due_on, today) : m.status === "on_the_way" && m.arrives_at ? arrivalWords(m, today) : m.promised_for ? dayWords(m.promised_for, today) : "";
  const who = news.mine ? "You say" : news.company ? `${news.company} says` : job.seat.side === "viewer" ? "" : "A supplier says";
  return { title: who ? `${who}: ${line.name} is running late` : `${line.name} is running late`, when: news.day_open || !fresh ? `The new day is not known yet.${old ? ` It was planned for ${old}.` : ""}` : `Now ${fresh}${old ? `, was ${old}` : ""}.` };
}
/** The messages at the top of a job: the ones that touch this company and that it has not confirmed. Who only looks gets every one it may see, there is nothing to press. */
export const unreadLate = (job: LinkJob) => job.late.filter((n) => (job.seat.side === "viewer" ? true : n.for_us && !n.mine && !n.got));

// ---- What came ----
export const hasProblem = (d: LinkDelivery) => Boolean(d.short || d.damaged || d.wrong);
export const openProblem = (m: Pick<LinkMaterial, "came">) => m.came?.find((d) => hasProblem(d) && !d.settled_at) ?? null;
export const problemWords = (d: LinkDelivery) => upper([d.short ? "something is missing" : "", d.damaged ? "something is broken" : "", d.wrong ? "not what was ordered" : ""].filter(Boolean).join(", "));

// ---- The start of a job ----
/** Later than first planned, but this company knows it and nothing waits for it: that is the new plan, not a worry. */
const newPlan = (n: LinkLate | undefined, told: boolean | undefined, holds: Held[]) => Boolean(told && n && !n.day_open && !holds.length && (n.mine || n.got || !n.for_us));
export type LinkWorry = { key: string; kind: LinkKind; id: string; title: string; why: string; tone: Tone; holds: Held[] };
export function jobToday(job: LinkJob, now: Date, chain = lateChain(job, now)) {
  const today = dayOf(now);
  const news = new Map(job.late.map((n) => [n.item_id, n]));
  const worries: LinkWorry[] = [];
  // Something that comes in time for its own day and still holds up a crew is a worry too.
  for (const m of job.materials) { const { tone, why, told } = materialTone(m, now, news.get(m.id)), holds = chain.held("material", m.id); if (newPlan(news.get(m.id), told, holds)) continue; if (tone === "late" || tone === "risk" || holds.length) worries.push({ key: `m${m.id}`, kind: "material", id: m.id, title: m.name, why: why || `Comes ${dayWords(comesOn(m) ?? today, today)}`, tone: tone === "late" ? "late" : "risk", holds }); }
  // What came short or broken stays a worry until the side that took it says it is settled.
  for (const m of job.materials) { const bad = openProblem(m); if (bad && !worries.some((w) => w.id === m.id)) worries.push({ key: `p${m.id}`, kind: "material", id: m.id, title: m.name, why: problemWords(bad), tone: "risk", holds: [] }); }
  for (const d of job.deadlines) { const tone = deadlineTone(d, today); if (tone === "late") worries.push({ key: `d${d.id}`, kind: "deadline", id: d.id, title: d.name, why: `Was due ${dayWords(d.due_on, today)}`, tone, holds: chain.held("deadline", d.id) }); }
  for (const w of job.work) {
    const { tone, why, told } = workTone(w, today, news.get(w.id)), holds = chain.held("work", w.id), what = w.status === "waiting" ? job.materials.find((m) => m.id === w.waits_for) : null;
    if (w.status !== "waiting" && ((tone !== "late" && tone !== "risk") || newPlan(news.get(w.id), told, holds))) continue;
    worries.push({ key: `w${w.id}`, kind: "work", id: w.id, title: w.name, why: why || (what && !isHere(what) ? `${w.company} waits for ${what.name}` : `${w.company} is waiting`), tone: tone === "late" ? "late" : "risk", holds });
  }
  if (isDone(job)) worries.length = 0;
  worries.sort((a, b) => Number(b.tone === "late") - Number(a.tone === "late") || b.holds.length - a.holds.length);
  const open = job.deadlines.filter((d) => !d.done_on && d.due_on >= today).sort((a, b) => a.due_on.localeCompare(b.due_on));
  return {
    today, worries, next: open[0] ?? null,
    arriving: job.materials.filter((m) => comesToday(m, today) && !news.get(m.id)?.day_open).sort((a, b) => (a.arrives_at ?? "9").localeCompare(b.arrives_at ?? "9")),
    moving: job.materials.filter((m) => m.status === "on_the_way").length,
    late: worries.filter((w) => w.tone === "late").length,
    people: job.work.filter((w) => onSite(w, today)).reduce((sum, w) => sum + (w.people ?? 0), 0),
    unanswered: job.companies.filter((c) => c.status === "invited").length,
  };
}
export const onSite = (w: Pick<LinkWork, "status" | "starts_on" | "ends_on">, day: string) => w.status !== "done" && Boolean(w.starts_on) && w.starts_on! <= day && (w.ends_on ?? w.starts_on!) >= day;

// ---- Three weeks ahead ----
export type AheadItem = { key: string; kind: LinkKind; id: string; text: string; company: string | null; tone: Tone };
export type AheadDay = { day: string; people: number; items: AheadItem[] };
export function lookAhead(job: LinkJob, now: Date, weeks = 3, chain = lateChain(job, now)): AheadDay[][] {
  const today = dayOf(now);
  const news = new Map(job.late.map((n) => [n.item_id, n]));
  const calm = (kind: LinkKind, id: string, { tone, told }: { tone: Tone; told?: boolean }): Tone => (newPlan(news.get(id), told, told ? chain.held(kind, id) : []) ? "fine" : tone);
  const crews = new Map(job.work.map((w) => [w.id, calm("work", w.id, workTone(w, today, news.get(w.id)))]));
  const monday = addDays(today, -((noon(today).getDay() + 6) % 7));
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, n) => {
    const day = addDays(monday, week * 7 + n);
    const items: AheadItem[] = [];
    for (const d of job.deadlines) if (d.due_on === day) items.push({ key: `d${d.id}`, kind: "deadline", id: d.id, text: d.name, company: d.company, tone: deadlineTone(d, today) });
    for (const m of job.materials) if (!isHere(m)) {
      const tone = calm("material", m.id, materialTone(m, now, news.get(m.id)));
      const comes = comesOn(m);
      if (comes === day) items.push({ key: `a${m.id}`, kind: "material", id: m.id, text: `Arrives: ${m.name}`, company: m.company, tone });
      if (m.needed_by === day && comes !== day) items.push({ key: `n${m.id}`, kind: "material", id: m.id, text: `Needed: ${m.name}`, company: m.company, tone });
    }
    for (const w of job.work) if (w.status !== "done") {
      if (w.starts_on === day) items.push({ key: `s${w.id}`, kind: "work", id: w.id, text: w.ends_on === day || !w.ends_on ? w.name : `Starts: ${w.name}`, company: w.company, tone: crews.get(w.id)! });
      else if (w.ends_on === day) items.push({ key: `e${w.id}`, kind: "work", id: w.id, text: `Ends: ${w.name}`, company: w.company, tone: crews.get(w.id)! });
    }
    return { day, people: job.work.filter((w) => onSite(w, day)).reduce((sum, w) => sum + (w.people ?? 0), 0), items };
  }));
}

// ---- Who may do what. The database decides again; this only keeps buttons away that would be refused. ----
export type LineRight = "all" | "bring" | "none";
export function lineRight(side: LinkSide, line: { mine: boolean; bring?: boolean }): LineRight {
  if (side === "runner" || (line.mine && side === "partner")) return "all";
  return line.bring && side !== "viewer" ? "bring" : "none";
}
/** The same for a line on its job: a job that is done has nothing left to change. */
export const rightAt = (job: Pick<LinkJob, "job" | "seat">, line: { mine: boolean; bring?: boolean }): LineRight => (isDone(job) ? "none" : lineRight(job.seat.side, line));
/** One press for a crew: it has started, it is done. A start in the future is not offered, that is what "Change" is for. */
export function workSteps(w: LinkWork, right: LineRight, today: string): { to: WorkStatus; label: string }[] {
  if (right !== "all" || w.status === "done") return [];
  const start = { to: "here" as const, label: "Work has started" }, end = { to: "done" as const, label: "It is done" };
  if (w.status === "here") return [end];
  if (w.starts_on && w.starts_on > today) return [];
  return (lastDay(w) ?? "9") <= today ? [start, end] : [start];
}
/** The one next step of a material, for its big button. A supplier never says that something has arrived. */
export function nextStep(m: LinkMaterial, right: LineRight): { to: MaterialStatus; label: string } | null {
  if (right === "none") return null;
  if (m.status === "needed") return { to: "ordered", label: right === "bring" ? "We have the order" : "It is ordered" };
  if (m.status === "ordered" || m.status === "making") return { to: "on_the_way", label: "It is on the way" };
  if (right === "bring") return null;
  if (m.status === "on_the_way") return { to: "on_site", label: "It is here" };
  return m.status === "on_site" ? { to: "used", label: "It is used" } : null;
}

// ---- Fields of a line, for its form ----
export type LinkField = { key: string; label: string; type: "text" | "date" | "time" | "number" | "choice"; max?: number; hint?: string; must?: boolean; more?: boolean; options?: { value: string; label: string }[] };
const some = (empty: string, list: { value: string; label: string }[]) => [{ value: "", label: empty }, ...list];
const choices = (words: Record<string, string>) => Object.entries(words).map(([value, label]) => ({ value, label }));
const road: LinkField[] = [
  { key: "left_from", label: "Left from", type: "text", max: 160 }, { key: "left_at", label: "Left at", type: "time" },
  { key: "miles", label: "Miles to the site", type: "number", hint: "We work out the arrival from this and call it an estimate." }, { key: "arrives_at", label: "Arrives at", type: "time", hint: "Type it if you know it better." },
];
export function lineFields(kind: LinkKind, job: LinkJob, line: { id: string; mine: boolean; bring?: boolean } | null): LinkField[] {
  const right = line ? rightAt(job, line) : "all";
  const runner = job.companies.find((c) => c.side === "runner")?.name ?? "the company running the job";
  const seen: LinkField[] = !line || line.mine ? [{ key: "seen_by", label: "Who may see it", type: "choice", options: seenByChoices(job.seat.side, runner) }] : [];
  if (kind === "material" && right === "bring") return [
    { key: "status", label: "Where it stands", type: "choice", options: choices(materialWords).filter((o) => ["ordered", "making", "on_the_way"].includes(o.value)) }, { key: "promised_for", label: "Promised for", type: "date" }, ...road];
  if (kind === "material") return [
    { key: "name", label: "What", type: "text", max: 160, must: true }, { key: "amount", label: "How much", type: "text", max: 80, hint: "For example 40 cubic yards" },
    { key: "needed_by", label: "Needed on site by", type: "date" }, { key: "status", label: "Where it stands", type: "choice", options: choices(materialWords) }, { key: "promised_for", label: "Promised for", type: "date" },
    { key: "supplier_id", label: "Who brings it", type: "choice", options: some("Not on this job", job.companies.filter((c) => c.side !== "viewer").map((c) => ({ value: c.id, label: c.name }))), hint: "They then see this line and can say when it arrives." },
    { key: "holds_up", label: "What waits for it", type: "choice", options: some("Nothing", job.work.filter((w) => w.status !== "done").map((w) => ({ value: w.id, label: `${w.name} (${w.company})` }))), more: true },
    ...road.map((field) => ({ ...field, more: true })), { key: "spot", label: "Where on site", type: "text", max: 160, more: true }, ...seen];
  if (kind === "work") return [
    { key: "name", label: "What gets done", type: "text", max: 160, must: true }, { key: "people", label: "How many people", type: "number" }, { key: "starts_on", label: "First day on site", type: "date" }, { key: "ends_on", label: "Last day on site", type: "date" },
    { key: "status", label: "Where it stands", type: "choice", options: choices(workWords) }, { key: "waits_for", label: "Waits for", type: "choice", options: some("Nothing", job.materials.filter((m) => !isHere(m)).map((m) => ({ value: m.id, label: m.name }))) },
    { key: "after_id", label: "Starts after", type: "choice", options: some("Nothing", job.work.filter((w) => w.status !== "done" && w.id !== line?.id).map((w) => ({ value: w.id, label: `${w.name} (${w.company})` }))) },
    { key: "due_id", label: "Has to be ready for", type: "choice", options: some("No date", job.deadlines.filter((d) => !d.done_on).map((d) => ({ value: d.id, label: d.name }))) }, ...seen];
  return [
    { key: "name", label: "What has to be done", type: "text", max: 160, must: true }, { key: "due_on", label: "Due on", type: "date", must: true }, { key: "done_on", label: "Done on", type: "date", hint: "Empty while it is still open" },
    { key: "after_id", label: "Comes after", type: "choice", options: some("Nothing", job.deadlines.filter((d) => d.id !== line?.id).map((d) => ({ value: d.id, label: d.name }))) }, ...seen];
}

// What a form shows and what it sends. Only what somebody really changed goes out, so two people can work on different parts of the same line.
const localTime = (iso: string) => { const d = new Date(iso); return `${dayOf(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fieldValue = (field: LinkField, line: Record<string, unknown> | null): string => {
  const value = line?.[field.key];
  if (value === null || value === undefined) return field.type === "choice" ? field.options?.[0]?.value ?? "" : "";
  return field.type === "time" ? localTime(String(value)) : String(value);
};
export function changedFields(fields: LinkField[], line: Record<string, unknown> | null, form: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const now = (form[field.key] ?? "").trim();
    if (line && now === fieldValue(field, line).trim()) continue;
    if (!line && !now) continue;
    out[field.key] = now === "" ? null : field.type === "time" ? new Date(now).toISOString() : now;
  }
  // The arrival: typed by a person it is a time, worked out from the miles it is an estimate.
  if ("arrives_at" in out) out.arrives_guess = false;
  else if (("miles" in out || "left_at" in out) && fields.some((field) => field.key === "arrives_at")) {
    const typed = Boolean(line?.arrives_at) && line?.arrives_guess !== true;
    const guess = form.left_at && form.miles ? guessArrival(new Date(form.left_at).toISOString(), Number(form.miles)) : null;
    if (!typed) { out.arrives_at = guess; out.arrives_guess = guess !== null; }
  }
  return out;
}
/** Somebody else saved the line while its form was open: their news comes in, and what this person typed stays. Without this the old values in the form would be written over the new ones. */
export function keepTyped(fields: LinkField[], before: Record<string, unknown>, after: Record<string, unknown>, form: Record<string, string>): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field.key, (form[field.key] ?? "") === fieldValue(field, before) ? fieldValue(field, after) : form[field.key] ?? ""]));
}
export function formProblem(fields: LinkField[], form: Record<string, string>): string {
  const empty = fields.find((field) => field.must && !form[field.key]?.trim());
  if (empty) return `Fill in "${empty.label}" first.`;
  const wrong = fields.find((field) => field.type === "number" && form[field.key]?.trim() && !(Number(form[field.key]) >= 0));
  if (wrong) return `"${wrong.label}" needs to be a number.`;
  if (form.starts_on && form.ends_on && form.ends_on < form.starts_on) return "The last day is before the first day.";
  return "";
}

// ---- The record of changes ----
const fieldWords: Record<string, string> = {
  name: "the name", place: "the place", starts_on: "the first day", ends_on: "the last day", status: "where it stands", amount: "how much", supplier_id: "who brings it", needed_by: "when it is needed", promised_for: "the promised day",
  left_from: "where it left", left_at: "when it left", miles: "the miles", arrives_at: "the arrival", arrives_guess: "", spot: "where on site", holds_up: "what waits for it", people: "how many people", waits_for: "what it waits for",
  due_on: "the due day", done_on: "the day it was done", after_id: "what comes before it", due_id: "the date it has to be ready for", why: "why", seen_by: "who may see it", got: "what came", rest_on: "the rest comes",
};
const states: Record<string, string> = { ...workWords, ...jobWords, ...materialWords };
function said(field: string, value: unknown, today: string): string {
  if (value === null || value === undefined || value === "") return "nothing";
  const text = String(value);
  if (field === "status") return states[text] ?? text;
  if (/(_on|_by|_for)$/.test(field) && /^\d{4}-\d\d-\d\d$/.test(text)) return dayWords(text, today);
  return field === "left_at" || field === "arrives_at" ? `${timeWords(text)}, ${dayWords(dayOf(new Date(text)), today)}` : text;
}
export function eventWords(e: LinkEvent, today: string): { title: string; lines: string[] } {
  const verb = { added: "added", changed: "changed", removed: "removed", invited: "invited", joined: "joined the job", left: "is off the job", late: "says that", came: "signed for", unsigned: "took back the signature for" }[e.what];
  const who = e.company ?? (e.person ? "Somebody" : "A supplier"); // a supplier of another partner is not named
  const title = e.what === "joined" || e.what === "left" ? `${e.name} ${verb}` : e.what === "late" ? `${who} ${verb} ${e.name} is running late` : `${who} ${verb} ${e.name}`;
  const lines = e.changes.filter((c) => fieldWords[c.field] !== "" && !(e.what === "came" && !("to" in c))).map((c) => {
    if (c.field === "more_comes") return c.to === true ? "More is still to come" : "That was all of it";
    if (c.field === "day_open") return "The new day is not known yet";
    const what = upper(fieldWords[c.field] ?? c.field.replaceAll("_", " "));
    if (!("to" in c) || c.field === "seen_by") return `${what} changed`;
    return c.from === null || c.from === undefined ? `${what}: ${said(c.field, c.to, today)}` : `${what}: ${said(c.field, c.to, today)}, was ${said(c.field, c.from, today)}`;
  });
  return { title, lines };
}

// ---- Addresses inside Web Link ----
export const linkTabs = ["today", "materials", "companies", "schedule", "questions", "fixes", "log", "numbers", "week", "changes", "more"] as const;
export type LinkTab = (typeof linkTabs)[number];
export type LinkPlace = { page: "jobs" | "company" | "plan" | "join" } | { page: "job"; id: string; tab: LinkTab };
export function linkPlace(pathname: string): LinkPlace {
  const parts = pathname.replace(/\/+$/, "").split("/").slice(2);
  if (parts[0] === "job" && /^[0-9a-f-]{36}$/i.test(parts[1] ?? "")) return { page: "job", id: parts[1], tab: linkTabs.find((tab) => tab === parts[2]) ?? "today" };
  return { page: parts[0] === "company" || parts[0] === "plan" || parts[0] === "join" ? parts[0] : "jobs" };
}
export const jobHref = (id: string, tab: LinkTab = "today") => `/link/job/${id}${tab === "today" ? "" : `/${tab}`}`;
export const tabsFor = (side: LinkSide): LinkTab[] => (side === "viewer" ? ["today", "schedule", "questions", "fixes"] : side === "supplier" ? ["materials", "companies", "questions", "fixes"] : [...linkTabs]);
