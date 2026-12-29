// Everything Web Link works out by itself: what is late, what arrives when, the three weeks ahead, the words. No imports and no clock of its own, so scripts/test-web-link.mjs can check it.
// The names are the ones the database sends (docs/drafts/migrations/92_web_link.sql). What somebody may see is decided there, never here.
export type LinkSide = "runner" | "partner" | "supplier" | "viewer";
export type LinkKind = "material" | "work" | "deadline";
export type SeenBy = "job" | "runner" | "own";
export type MaterialStatus = "needed" | "ordered" | "making" | "on_the_way" | "on_site" | "used" | "returned";
export type WorkStatus = "planned" | "here" | "waiting" | "done";
type Mine = { note?: string | null; cost?: number | null };
export type LinkMaterial = Mine & { id: string; company: string; mine: boolean; bring: boolean; name: string; amount: string | null; needed_by: string | null; promised_for: string | null; status: MaterialStatus; left_from: string | null; left_at: string | null; miles: number | null; arrives_at: string | null; arrives_guess: boolean; spot: string | null; version: number; seen_by?: SeenBy; supplier_id?: string | null; holds_up?: string | null };
export type LinkWork = Mine & { id: string; company: string; mine: boolean; seen_by: SeenBy; name: string; people: number | null; starts_on: string | null; ends_on: string | null; status: WorkStatus; waits_for: string | null; version: number };
export type LinkDeadline = Mine & { id: string; company: string | null; mine: boolean; seen_by: SeenBy; name: string; due_on: string; done_on: string | null; after_id: string | null; version: number };
export type LinkCompany = { id: string; name: string; side: LinkSide; mine: boolean; does?: string | null; status?: "invited" | "active"; contact_name?: string | null; contact_phone?: string | null; ours?: boolean; invite?: { id: string; email: string; expires_at: string } | null };
export type LinkJobHead = { id: string; name: string; place: string | null; starts_on: string | null; ends_on: string | null; status: "planned" | "running" | "done" };
export type LinkJob = { job: LinkJobHead & { version: number }; seat: { id: string; side: LinkSide; company_id: string; lead: boolean }; companies: LinkCompany[]; materials: LinkMaterial[]; work: LinkWork[]; deadlines: LinkDeadline[] };
export type LinkJobRow = LinkJobHead & { side: LinkSide; runner: string | null };
export type LinkPerson = { id: string; name: string; role: "lead" | "member" };
export type LinkMe = { on: boolean; me?: LinkPerson; company?: { id: string; name: string; trade: string | null; jobs_allowed: number; jobs_running: number } | null; people?: LinkPerson[]; invited?: { id: string; name: string; email: string; role: "lead" | "member"; expires_at: string }[] };
export type LinkEvent = { id: number; at: string; company: string | null; person: string | null; mine: boolean; kind: "job" | "company" | LinkKind; item_id: string | null; what: "added" | "changed" | "removed" | "invited" | "joined" | "left"; name: string; changes: { field: string; from?: unknown; to?: unknown }[] };

// ---- Words ----
export const sideWords: Record<LinkSide, { label: string; you: string; can: string }> = {
  runner: { label: "Runs the job", you: "You run this job", can: "Sees everything that is shared and decides who is on the job." },
  partner: { label: "Partner", you: "You are a partner", can: "Sees what is shared with the job. Adds its own materials, crews and dates." },
  supplier: { label: "Supplier", you: "You are a supplier", can: "Sees only the materials it brings, and says when they arrive." },
  viewer: { label: "Looks only", you: "You can look at it", can: "Sees the job and the shared dates. Changes nothing. For a client or an inspector." },
};
export const materialWords: Record<MaterialStatus, string> = { needed: "Needed", ordered: "Ordered", making: "Being made or packed", on_the_way: "On the way", on_site: "On site", used: "Used", returned: "Sent back" };
export const workWords: Record<WorkStatus, string> = { planned: "Planned", here: "Working now", waiting: "Waiting", done: "Done" };
export const jobWords: Record<LinkJobHead["status"], string> = { planned: "Planned", running: "Running", done: "Done" };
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

// ---- What is late, and what is going to be ----
export type Tone = "late" | "risk" | "fine" | "done";
export const isHere = (m: Pick<LinkMaterial, "status">) => m.status === "on_site" || m.status === "used" || m.status === "returned";
export function materialTone(m: LinkMaterial, now: Date): { tone: Tone; why: string } {
  if (isHere(m)) return { tone: "done", why: "" };
  const today = dayOf(now);
  if (m.needed_by && m.needed_by < today) return { tone: "late", why: `Needed ${dayWords(m.needed_by, today)} and not here yet` };
  const comes = m.arrives_at && m.status === "on_the_way" ? dayOf(new Date(m.arrives_at)) : m.promised_for;
  if (m.needed_by && comes && comes > m.needed_by) return { tone: "risk", why: `Comes ${daysWords(daysBetween(m.needed_by, comes))} after it is needed` };
  if (m.status === "on_the_way" && m.arrives_at && now.getTime() - new Date(m.arrives_at).getTime() > 30 * 60_000) return { tone: "risk", why: `Should have been here at ${timeWords(m.arrives_at)}${dayOf(new Date(m.arrives_at)) === today ? "" : `, ${dayWords(dayOf(new Date(m.arrives_at)), today)}`}` };
  if (m.status !== "on_the_way" && m.promised_for && m.promised_for < today) return { tone: "risk", why: `Promised for ${dayWords(m.promised_for, today)} and not on the way yet` };
  if (m.status === "needed" && m.needed_by && daysBetween(today, m.needed_by) <= 3) return { tone: "risk", why: `Needed ${dayWords(m.needed_by, today)} and not ordered yet` };
  return { tone: "fine", why: "" };
}
export const deadlineTone = (d: Pick<LinkDeadline, "due_on" | "done_on">, today: string): Tone => (d.done_on ? "done" : d.due_on < today ? "late" : daysBetween(today, d.due_on) <= 2 ? "risk" : "fine");
export function comesToday(m: LinkMaterial, today: string): boolean {
  if (isHere(m)) return false;
  return m.status === "on_the_way" && m.arrives_at ? dayOf(new Date(m.arrives_at)) === today : m.promised_for === today;
}

// ---- The start of a job ----
export type LinkWorry = { key: string; kind: LinkKind; id: string; title: string; why: string; tone: Tone };
export function jobToday(job: LinkJob, now: Date) {
  const today = dayOf(now);
  const worries: LinkWorry[] = [];
  for (const m of job.materials) { const { tone, why } = materialTone(m, now); if (tone === "late" || tone === "risk") worries.push({ key: `m${m.id}`, kind: "material", id: m.id, title: m.name, why, tone }); }
  for (const d of job.deadlines) { const tone = deadlineTone(d, today); if (tone === "late") worries.push({ key: `d${d.id}`, kind: "deadline", id: d.id, title: d.name, why: `Was due ${dayWords(d.due_on, today)}`, tone }); }
  for (const w of job.work) if (w.status === "waiting") {
    const what = job.materials.find((m) => m.id === w.waits_for);
    worries.push({ key: `w${w.id}`, kind: "work", id: w.id, title: w.name, why: what && !isHere(what) ? `${w.company} waits for ${what.name}` : `${w.company} is waiting`, tone: "risk" });
  }
  worries.sort((a, b) => Number(b.tone === "late") - Number(a.tone === "late"));
  const open = job.deadlines.filter((d) => !d.done_on && d.due_on >= today).sort((a, b) => a.due_on.localeCompare(b.due_on));
  return {
    today, worries, next: open[0] ?? null,
    arriving: job.materials.filter((m) => comesToday(m, today)).sort((a, b) => (a.arrives_at ?? "9").localeCompare(b.arrives_at ?? "9")),
    moving: job.materials.filter((m) => m.status === "on_the_way").length,
    late: worries.filter((w) => w.tone === "late").length,
    people: job.work.filter((w) => onSite(w, today)).reduce((sum, w) => sum + (w.people ?? 0), 0),
    unanswered: job.companies.filter((c) => c.status === "invited").length,
  };
}
const onSite = (w: LinkWork, day: string) => w.status !== "done" && Boolean(w.starts_on) && w.starts_on! <= day && (w.ends_on ?? w.starts_on!) >= day;

// ---- Three weeks ahead ----
export type AheadItem = { key: string; kind: LinkKind; id: string; text: string; company: string | null; tone: Tone };
export type AheadDay = { day: string; people: number; items: AheadItem[] };
export function lookAhead(job: LinkJob, now: Date, weeks = 3): AheadDay[][] {
  const today = dayOf(now);
  const monday = addDays(today, -((noon(today).getDay() + 6) % 7));
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: 7 }, (_, n) => {
    const day = addDays(monday, week * 7 + n);
    const items: AheadItem[] = [];
    for (const d of job.deadlines) if (d.due_on === day) items.push({ key: `d${d.id}`, kind: "deadline", id: d.id, text: d.name, company: d.company, tone: deadlineTone(d, today) });
    for (const m of job.materials) if (!isHere(m)) {
      const { tone } = materialTone(m, now);
      const comes = m.status === "on_the_way" && m.arrives_at ? dayOf(new Date(m.arrives_at)) : m.promised_for;
      if (comes === day) items.push({ key: `a${m.id}`, kind: "material", id: m.id, text: `Arrives: ${m.name}`, company: m.company, tone });
      if (m.needed_by === day && comes !== day) items.push({ key: `n${m.id}`, kind: "material", id: m.id, text: `Needed: ${m.name}`, company: m.company, tone });
    }
    for (const w of job.work) if (w.status !== "done") {
      if (w.starts_on === day) items.push({ key: `s${w.id}`, kind: "work", id: w.id, text: w.ends_on === day || !w.ends_on ? w.name : `Starts: ${w.name}`, company: w.company, tone: "fine" });
      else if (w.ends_on === day) items.push({ key: `e${w.id}`, kind: "work", id: w.id, text: `Ends: ${w.name}`, company: w.company, tone: "fine" });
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
  const right = line ? lineRight(job.seat.side, line) : "all";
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
    { key: "status", label: "Where it stands", type: "choice", options: choices(workWords) }, { key: "waits_for", label: "Waits for", type: "choice", options: some("Nothing", job.materials.filter((m) => !isHere(m)).map((m) => ({ value: m.id, label: m.name }))) }, ...seen];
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
  due_on: "the due day", done_on: "the day it was done", after_id: "what comes before it", seen_by: "who may see it",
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
  const verb = { added: "added", changed: "changed", removed: "removed", invited: "invited", joined: "joined the job", left: "is off the job" }[e.what];
  const title = e.what === "joined" || e.what === "left" ? `${e.name} ${verb}` : `${e.company ?? "Somebody"} ${verb} ${e.name}`;
  const lines = e.changes.filter((c) => fieldWords[c.field] !== "").map((c) => {
    const what = upper(fieldWords[c.field] ?? c.field.replaceAll("_", " "));
    if (!("to" in c) || c.field === "seen_by") return `${what} changed`;
    return c.from === null || c.from === undefined ? `${what}: ${said(c.field, c.to, today)}` : `${what}: ${said(c.field, c.to, today)}, was ${said(c.field, c.from, today)}`;
  });
  return { title, lines };
}

// ---- Addresses inside Web Link ----
export const linkTabs = ["today", "materials", "companies", "schedule", "changes"] as const;
export type LinkTab = (typeof linkTabs)[number];
export type LinkPlace = { page: "jobs" | "company" | "join" } | { page: "job"; id: string; tab: LinkTab };
export function linkPlace(pathname: string): LinkPlace {
  const parts = pathname.replace(/\/+$/, "").split("/").slice(2);
  if (parts[0] === "job" && /^[0-9a-f-]{36}$/i.test(parts[1] ?? "")) return { page: "job", id: parts[1], tab: linkTabs.find((tab) => tab === parts[2]) ?? "today" };
  return { page: parts[0] === "company" || parts[0] === "join" ? parts[0] : "jobs" };
}
export const jobHref = (id: string, tab: LinkTab = "today") => `/link/job/${id}${tab === "today" ? "" : `/${tab}`}`;
export const tabsFor = (side: LinkSide): LinkTab[] => (side === "viewer" ? ["today", "schedule"] : side === "supplier" ? ["materials", "companies"] : [...linkTabs]);
