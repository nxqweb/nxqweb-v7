// The fix list: what has to be put right, who does it, by when, and who says that it is good. Rules and words without a clock or a network of their own. Tested in scripts/test-web-link.mjs. Who may read what is decided in the database.
import { dayWords, daysBetween, upper, type LinkCompany, type LinkFix, type LinkFixTalk, type LinkJob, type Tone } from "./webLink.ts";

const nobody = "a company that is gone";
export const isOver = (f: Pick<LinkFix, "status">) => f.status === "checked" || f.status === "back" || f.status === "dropped";
export const isOwn = (f: Pick<LinkFix, "mine" | "for_us">) => f.mine && f.for_us;
/** What is urgent first, then the nearest day. */
const first = (a: LinkFix, b: LinkFix) => Number(b.urgent) - Number(a.urgent) || (a.due_on ?? "9").localeCompare(b.due_on ?? "9") || a.asked_at.localeCompare(b.asked_at);
/** toFix: ours to put right. toCheck: we gave it, now it is our turn again. waiting: others work on it. */
export type FixGroups = { toFix: LinkFix[]; toCheck: LinkFix[]; waiting: LinkFix[]; over: LinkFix[] };
export function fixGroups(fixes: LinkFix[]): FixGroups {
  const groups: FixGroups = { toFix: [], toCheck: [], waiting: [], over: [] };
  for (const f of fixes) (isOver(f) ? groups.over : f.for_us && f.status === "open" ? groups.toFix : f.mine && f.status !== "open" ? groups.toCheck : groups.waiting).push(f);
  groups.toFix.sort(first); groups.toCheck.sort(first); groups.waiting.sort(first);
  return groups;
}
/** What somebody else waits for: our own list is nobody else's business. */
export const fixesForUs = (job: Pick<LinkJob, "fixes">) => { const { toFix, toCheck } = fixGroups(job.fixes); return [...toFix.filter((f) => !isOwn(f)), ...toCheck]; };
/** How far the whole list is. What was taken back or dropped never had to be done, and what was handed on is counted once. */
export function fixCount(fixes: LinkFix[]): { all: number; good: number } {
  const real = fixes.filter((f) => f.status !== "back" && f.status !== "dropped" && !f.passed_from);
  return { all: real.length, good: real.filter((f) => f.status === "checked").length };
}
export function fixTone(f: LinkFix, today: string): { tone: Tone; label: string } {
  if (f.status === "checked") return { tone: "done", label: isOwn(f) ? "Done" : "Checked and good" };
  if (f.status === "back") return { tone: "fine", label: "Taken back" };
  if (f.status === "dropped") return { tone: "fine", label: "Closed, a company left" };
  if (f.status === "fixed") return f.mine ? { tone: "risk", label: "Fixed, look if it is good" } : { tone: "fine", label: "Fixed, not checked yet" };
  if (f.status === "not_ours") return f.mine ? { tone: "risk", label: "They say it is not theirs" } : { tone: "fine", label: f.for_us ? "You said it is not yours" : "Not theirs, they say" };
  if (f.due_on && f.due_on < today) return { tone: "late", label: `Was due ${dayWords(f.due_on, today)}` };
  if (f.urgent) return { tone: "risk", label: f.due_on ? `Urgent, due ${dayWords(f.due_on, today)}` : "Urgent" };
  if (f.due_on) return { tone: daysBetween(today, f.due_on) <= 1 ? "risk" : "fine", label: `Due ${dayWords(f.due_on, today)}` };
  return { tone: "fine", label: "Open" };
}
export function fixWho(f: LinkFix): string {
  if (isOwn(f)) return f.private ? "Our own list, only for us" : "Our own list";
  if (f.mine) return `You gave it to ${f.to ?? nobody}`;
  return f.for_us ? `From ${f.from ?? nobody} to you` : f.from === f.to ? `${f.from ?? upper(nobody)}, own list` : `${f.from ?? upper(nobody)} to ${f.to ?? nobody}`;
}
/** The number is counted between two companies, so it only means something together with them. */
export type FixSay = LinkFixTalk["says"];
export function fixSteps(f: LinkFix): FixSay[] {
  if (isOver(f)) return [];
  const own = isOwn(f), open = f.status === "open", steps: FixSay[] = [];
  if (f.for_us && open) steps.push("fixed");
  if (f.for_us && open && !own) steps.push("not_ours");
  if (f.mine && !own && f.status === "fixed") steps.push("checked");
  if (f.mine && !own && !open) steps.push("again");
  if (f.mine && open) steps.push("day");
  if (f.mine || f.for_us) steps.push("note");
  if (f.mine) steps.push("back");
  return steps;
}
export const mayHandOn = (f: LinkFix, others: LinkCompany[]) => f.for_us && !f.mine && f.status === "open" && others.some((company) => !company.mine && company.name !== f.from);
export const sayWords: Record<FixSay, { button: string; label: string; send: string; said: string; must: boolean }> = {
  fixed: { button: "It is fixed", label: "What you did, if you want to say", send: "It is fixed", said: "Marked as fixed.", must: false },
  not_ours: { button: "Not ours", label: "Why it is not yours", send: "Send it back", said: "They can read why.", must: true },
  checked: { button: "It is good", label: "A word with it, if you want", send: "It is good", said: "Checked and good.", must: false },
  again: { button: "Not good yet", label: "What is still wrong", send: "Give it back to them", said: "It is open again.", must: true },
  day: { button: "Another day", label: "Why, if you want to say", send: "Save the day", said: "The day is changed.", must: false },
  note: { button: "Write something", label: "Your message", send: "Send", said: "Sent.", must: true },
  back: { button: "Take back", label: "Why, if you want to say", send: "Yes, take it back", said: "Taken back.", must: false },
};
export function talkWords(f: LinkFix, t: LinkFixTalk, today: string): { who: string; what: string } {
  const ours = t.by === "from" ? f.mine : f.for_us, company = t.by === "from" ? f.from : f.to;
  const what = { fixed: "says it is fixed", not_ours: "says it is not theirs", checked: "says it is good", again: "says it is not good yet", back: "took it back", day: t.day ? `moved it to ${dayWords(t.day, today)}` : "took the day off", note: "" }[t.says];
  return { who: [t.name ?? "Somebody", ours ? "" : company ?? nobody].filter(Boolean).join(", "), what };
}

// ---- A new one ----
export type FixForm = { to: string; title: string; place: string; words: string; due_on: string; urgent: boolean; about: string; private: boolean };
export const fixStart = (to: string, from?: LinkFix): FixForm => ({ to, title: from?.title ?? "", place: from?.place ?? "", words: from?.words ?? "", due_on: from?.due_on ?? "", urgent: from?.urgent ?? false, about: "", private: false });
/** After one is sent the next one is mostly in the same place for the same company: walking through a building, room by room. */
export const fixNext = (form: FixForm): FixForm => ({ ...form, title: "", words: "", urgent: false, about: "" });
export function fixDetails(form: FixForm, own: boolean, today: string, from?: LinkFix): { details: Record<string, unknown> } | { problem: string } {
  if (!form.to) return { problem: "Pick who fixes it." };
  if (!form.title.trim()) return { problem: "Say in a few words what is wrong." };
  if (/[<>]/.test(form.title + form.place)) return { problem: "Leave < and > out of the first line and the place." };
  if (form.due_on && form.due_on < today) return { problem: "This day is over already. Pick a later one." };
  const [kind, id] = form.about.split(":");
  return { details: { title: form.title.trim(), place: form.place.trim(), words: form.words.trim(), due_on: form.due_on, urgent: form.urgent, ...(own ? { private: form.private } : {}), ...(id ? { about_kind: kind, about_id: id } : {}), ...(from ? { passed_from: from.id } : {}) } };
}
/** Everybody this company may give something to; itself comes first when it keeps a list of its own. */
export function fixers(job: LinkJob): { id: string; name: string; own: boolean }[] {
  const own = job.seat.side === "runner" || job.seat.side === "partner" ? [{ id: job.seat.id, name: "Our own company", own: true }] : [];
  return [...own, ...job.companies.filter((company) => company.ask).map(({ id, name }) => ({ id, name, own: false }))];
}
export function fixFits(f: LinkFix, find: string): boolean {
  const words = find.trim().toLowerCase();
  return !words || [f.title, f.place, f.words, f.from, f.to, f.about?.name].some((text) => text?.toLowerCase().includes(words));
}
