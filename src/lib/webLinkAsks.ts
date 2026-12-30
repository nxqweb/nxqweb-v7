// Signing for what came, questions and changes: the rules and the words, without a clock or a network of its own. Tested in scripts/test-web-link.mjs. Who may read what is decided in the database.
import { dayOf, daysBetween, daysWords, dayWords, timeWords, type LinkAsk, type LinkCompany, type LinkDelivery, type LinkJob, type LinkKind, type LinkMaterial } from "./webLink.ts";

// ---- Signing for what came ----
export type SignForm = { got: string; came_at: string; ticket: string; spot: string; short: boolean; damaged: boolean; wrong: boolean; words: string; more_comes: boolean; rest_on: string };
export const signStart = (m: Pick<LinkMaterial, "amount" | "spot" | "came">, at: string): SignForm => ({ got: m.came?.length ? "" : m.amount ?? "", came_at: at, ticket: "", spot: m.spot ?? "", short: false, damaged: false, wrong: false, words: "", more_comes: false, rest_on: "" });
export function signDetails(form: SignForm, now: Date): { details: Record<string, unknown> } | { problem: string } {
  const at = form.came_at ? new Date(form.came_at) : now;
  if (Number.isNaN(at.getTime())) return { problem: "Pick when it came." };
  if (at.getTime() > now.getTime() + 15 * 60_000) return { problem: "This time is still to come. Sign when it is here." };
  const bad = form.short || form.damaged || form.wrong;
  if (bad && !form.words.trim()) return { problem: "Say in a few words what is wrong." };
  if (form.more_comes && form.rest_on && form.rest_on < dayOf(at)) return { problem: "The rest can't come before this delivery." };
  return { details: { got: form.got, came_at: at.toISOString(), ticket: form.ticket, spot: form.spot, more_comes: form.more_comes, rest_on: form.more_comes ? form.rest_on : "", short: form.short, damaged: form.damaged, wrong: form.wrong, words: bad ? form.words : "" } };
}
export function cameWords(d: LinkDelivery, today: string): string {
  const day = dayOf(new Date(d.came_at)), rest = d.more_comes ? ` The rest ${d.rest_on ? `comes ${dayWords(d.rest_on, today)}` : "is still to come"}.` : "";
  return `Came ${dayWords(day, today)}, ${timeWords(d.came_at)}${d.got ? `: ${d.got}` : ""}.${rest}`;
}
/** Buttons at a delivery. takes: our company is on the side that took it. brings: we brought it. */
export function deliverySteps(d: LinkDelivery, newest: boolean, takes: boolean, brings: boolean) {
  const bad = Boolean(d.short || d.damaged || d.wrong), open = bad && !d.settled_at;
  return { settle: open && takes, answer: open && brings, unsign: takes && d.mine === true && newest && !d.answered_at && !d.settled_at };
}

// ---- Questions and changes ----
export const askName = (a: Pick<LinkAsk, "kind" | "number">) => `${a.kind === "question" ? "Question" : "Change"} ${a.number}`;
export const gone = "A company that is gone";
export function between(a: LinkAsk): string {
  if (a.mine) return `You to ${a.to ?? gone}`;
  return `${a.from ?? gone} to ${a.for_us ? "you" : a.to ?? gone}`;
}
/** Open ones for this company, the ones with the nearest day first. */
export const waitingForUs = (job: Pick<LinkJob, "asks">) => job.asks.filter((a) => a.for_us && a.status === "open").sort((a, b) => (a.answer_by ?? "9").localeCompare(b.answer_by ?? "9") || a.asked_at.localeCompare(b.asked_at));
export type AskGroups = { ours: LinkAsk[]; theirs: LinkAsk[]; done: LinkAsk[] };
export function askGroups(job: Pick<LinkJob, "asks">): AskGroups {
  const ours = waitingForUs(job);
  return { ours, theirs: job.asks.filter((a) => a.status === "open" && !a.for_us), done: job.asks.filter((a) => a.status !== "open") };
}
export function askTone(a: LinkAsk, today: string): { tone: "late" | "risk" | "fine" | "done"; label: string } {
  if (a.status === "yes") return { tone: "done", label: "Agreed by both" };
  if (a.status === "answered") return { tone: "done", label: "Answered" };
  if (a.status === "no") return { tone: "fine", label: "No" };
  if (a.status === "back") return { tone: "fine", label: "Taken back" };
  if (a.status === "dropped") return { tone: "fine", label: "Closed, a company left" };
  if (a.answer_by && a.answer_by < today) return { tone: "late", label: `Answer was due ${dayWords(a.answer_by, today)}` };
  if (a.answer_by && daysBetween(today, a.answer_by) <= 1) return { tone: "risk", label: `Answer by ${dayWords(a.answer_by, today)}` };
  return { tone: "fine", label: a.answer_by ? `Answer by ${dayWords(a.answer_by, today)}` : "Waiting for an answer" };
}
const usd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Math.abs(n));
export const costWords = (n: number | null) => (n === null ? "Not known yet" : n === 0 ? "No change" : `${usd(n)} ${n > 0 ? "more" : "less"}`);
export const shiftWords = (n: number | null) => (n === null ? "Not known yet" : n === 0 ? "No change" : `${daysWords(Math.abs(n))} ${n > 0 ? "longer" : "shorter"}`);

// The form asks "more, less, no change, not known" and a plain number, so nobody has to think about a minus.
export type Way = "" | "more" | "less" | "none";
export type AskForm = { to: string; title: string; words: string; answer_by: string; about: string; shared: boolean; costWay: Way; cost: string; daysWay: Way; days: string };
export const askStart = (to: string, about = ""): AskForm => ({ to, title: "", words: "", answer_by: "", about, shared: false, costWay: "", cost: "", daysWay: "", days: "" });
function signed(way: Way, typed: string, whole: boolean): number | null | undefined { // undefined: cannot be read
  if (way === "") return null;
  if (way === "none") return 0;
  const text = typed.replace(/[$,\s]/g, "");
  if (!(whole ? /^\d{1,4}$/ : /^\d{1,10}(\.\d{1,2})?$/).test(text) || Number(text) === 0) return undefined;
  return way === "less" ? -Number(text) : Number(text);
}
export function askDetails(kind: LinkAsk["kind"], form: AskForm, today: string): { details: Record<string, unknown> } | { problem: string } {
  if (!form.to) return { problem: "Pick a company." };
  if (!form.title.trim()) return { problem: kind === "question" ? "Type your question in a few words." : "Say in a few words what changes." };
  if (/[<>]/.test(form.title)) return { problem: "Leave < and > out of the first line." };
  if (form.answer_by && form.answer_by < today) return { problem: "This day is over already. Pick a later one." };
  const [aboutKind, aboutId] = form.about.split(":");
  const base = { title: form.title.trim(), words: form.words.trim(), answer_by: form.answer_by, ...(aboutId ? { about_kind: aboutKind, about_id: aboutId } : {}) };
  if (kind === "question") return { details: { ...base, shared: form.shared } };
  const cost = signed(form.costWay, form.cost, false), days = signed(form.daysWay, form.days, true);
  if (cost === undefined) return { problem: "Type the money as a number, for example 1200 or 1200.50." };
  if (days === undefined) return { problem: "Type the days as a whole number." };
  if (cost === null && days === null && !form.words.trim()) return { problem: "Say what changes: in words, in money or in days." };
  return { details: { ...base, cost, days } };
}
export const askable = (job: Pick<LinkJob, "companies">): LinkCompany[] => job.companies.filter((company) => company.ask);
/** Opening a question to the job works only between companies all partners know. */
export const mayShare = (job: LinkJob, to: string) => ["runner", "partner"].includes(job.seat.side) && ["runner", "partner"].includes(job.companies.find((company) => company.id === to)?.side ?? "");
/** Lines a question can be about, open ones first. */
export function aboutChoices(job: LinkJob): { value: string; label: string }[] {
  const pick = (kind: LinkKind, list: { id: string; name: string; seen_by?: string }[]) => list.filter((line) => line.seen_by !== "own").map((line) => ({ value: `${kind}:${line.id}`, label: line.name }));
  return [...pick("material", job.materials), ...pick("work", job.work), ...pick("deadline", job.deadlines)];
}
/** What both said yes to, per company: the money and the days on top of what was agreed at the start. open: a change whose money or days were not known. */
export type Agreed = { company: string; count: number; cost: number; days: number; unknownCost: number; unknownDays: number };
export function agreedChanges(job: Pick<LinkJob, "asks">): Agreed[] {
  const found = new Map<string, Agreed>();
  for (const a of job.asks) {
    if (a.kind !== "change" || a.status !== "yes" || !(a.mine || a.for_us)) continue;
    const company = (a.mine ? a.to : a.from) ?? gone, sum = found.get(company) ?? { company, count: 0, cost: 0, days: 0, unknownCost: 0, unknownDays: 0 };
    sum.count += 1; sum.cost = Math.round((sum.cost + (a.cost ?? 0)) * 100) / 100; sum.days += a.days ?? 0; // cents, not the crumbs a computer leaves
    if (a.cost === null) sum.unknownCost += 1;
    if (a.days === null) sum.unknownDays += 1;
    found.set(company, sum);
  }
  return [...found.values()].sort((a, b) => a.company.localeCompare(b.company));
}
