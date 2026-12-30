// The numbers of a job and its week on one page. Everything is worked out from what the database already lets this company read, so nobody gets a number about something they may not see.
// Rules and words without a clock or a network of their own. Tested in scripts/test-web-link.mjs.
import { addDays, comesOn, countedTo, dayOf, daysBetween, daysWords, dayWords, hasProblem, isDone, isHere, jobToday, upper, type LinkAsk, type LinkDay, type LinkDeadline, type LinkDelivery, type LinkJob, type LinkMaterial, type LinkWeek, type LinkWorry } from "./webLink.ts";
import { agreedChanges, costWords, gone, shiftWords } from "./webLinkAsks.ts";
import { dayFacts, hoursWords } from "./webLinkDays.ts";
import { fixCount, isOver } from "./webLinkFixes.ts";

export const times = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sum = (list: number[]) => Math.round(list.reduce((all, n) => all + n, 0) * 100) / 100;
/** The one in the middle: one answer that took a month does not make all the others look slow. */
export function middle(list: number[]): number | null {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b), half = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2);
}

// ---- Did it come when it was promised? ----
/** came is null while it is still out although its day is over: that counts as late already, or a supplier would only look bad once it delivers. */
export type Punctual = { material: LinkMaterial; delivery: LinkDelivery | null; by: string; day: string; promised: string | null; needed: string | null; late: number | null; afterNeeded: boolean };
const nobody = "Without a company named";
export function deliveries(job: LinkJob, today: string): Punctual[] {
  const names = new Map(job.companies.map((company) => [company.id, company.name])), out: Punctual[] = [];
  const line = (material: LinkMaterial, delivery: LinkDelivery | null, day: string, promised: string | null, needed: string | null) => {
    const due = promised ?? needed;
    out.push({ material, delivery, by: material.supplier_id ? names.get(material.supplier_id) ?? upper(gone) : nobody, day, promised, needed, late: due ? Math.max(0, daysBetween(due, day)) : null, afterNeeded: Boolean(needed && day > needed) });
  };
  for (const m of job.materials) {
    if (m.supplier_id === undefined) continue; // a supplier reads its own lines, not this page
    // company is only there for those who may talk about the delivery: the others read that it came, not how well.
    for (const d of m.came ?? []) if (d.company !== undefined) line(m, d, dayOf(new Date(d.came_at)), d.promised_on ?? null, d.needed_on ?? null);
    const due = m.first_promised ?? m.needed_by;
    if (!isHere(m) && due && due < today && (m.mine || job.seat.side === "runner")) line(m, null, today, m.first_promised ?? null, m.needed_by);
  }
  return out;
}
export type SupplierRow = { name: string; judged: number; asPromised: number; stillOut: number; afterNeeded: number; problems: number; daysLate: number | null };
export function bySupplier(list: Punctual[]): SupplierRow[] {
  const groups = new Map<string, Punctual[]>();
  for (const one of list) groups.set(one.by, [...(groups.get(one.by) ?? []), one]);
  return [...groups].map(([name, all]) => {
    const judged = all.filter((one) => one.late !== null), late = judged.filter((one) => one.late! > 0);
    return { name, judged: judged.length, asPromised: judged.length - late.length, stillOut: all.filter((one) => !one.delivery).length, afterNeeded: all.filter((one) => one.afterNeeded).length, problems: all.filter((one) => one.delivery && hasProblem(one.delivery)).length, daysLate: middle(late.map((one) => one.late!)) };
  }).sort((a, b) => Number(a.name === nobody) - Number(b.name === nobody) || b.judged - a.judged || a.name.localeCompare(b.name));
}
/** Two deliveries say nothing about a company. */
export const enough = (row: Pick<SupplierRow, "judged">) => row.judged >= 3;

// ---- Days gained or lost ----
/** days: later than first planned, or earlier with a minus. An open date that is over keeps moving with today. */
export type Moved = { deadline: LinkDeadline; first: string; now: string; days: number };
export function movedDates(job: Pick<LinkJob, "deadlines">, today: string): Moved[] {
  return job.deadlines.filter((d) => d.first_due).map((d) => { const now = d.done_on ?? (d.due_on < today ? today : d.due_on); return { deadline: d, first: d.first_due!, now, days: daysBetween(d.first_due!, now) }; });
}
export const movedWords = (days: number) => (days === 0 ? "As first planned" : `${daysWords(Math.abs(days))} ${days > 0 ? "later" : "earlier"}`);
/** The one everything runs towards: the last date of the plan. */
export const lastDate = (moved: Moved[]) => [...moved].sort((a, b) => b.first.localeCompare(a.first) || b.now.localeCompare(a.now))[0] ?? null;

// ---- Answers ----
const age = (from: string, to: string) => Math.max(0, daysBetween(dayOf(new Date(from)), dayOf(new Date(to))));
const inTalk = (a: LinkAsk) => a.mine || a.for_us;
export type Answers = { open: LinkAsk[]; oldest: number | null; oursTake: number | null; theirsTake: number | null };
export function answers(job: Pick<LinkJob, "asks">, now: Date): Answers {
  const ours = job.asks.filter(inTalk), took = (list: LinkAsk[]) => middle(list.filter((a) => a.answered_at && ["answered", "yes", "no"].includes(a.status)).map((a) => age(a.asked_at, a.answered_at!)));
  const open = ours.filter((a) => a.status === "open").sort((a, b) => a.asked_at.localeCompare(b.asked_at));
  return { open, oldest: open.length ? age(open[0].asked_at, now.toISOString()) : null, oursTake: took(ours.filter((a) => a.for_us)), theirsTake: took(ours.filter((a) => a.mine)) };
}
export const openDays = (a: Pick<LinkAsk, "asked_at">, now: Date) => age(a.asked_at, now.toISOString());
const takeWords = (days: number) => (days === 0 ? "the same day" : `after about ${daysWords(days)}`);
export const answerWords = ({ oursTake, theirsTake }: Answers) => [theirsTake === null ? "" : `Others answer you ${takeWords(theirsTake)}.`, oursTake === null ? "" : `You answer ${takeWords(oursTake)}.`].filter(Boolean).join(" ");

// ---- Changes and the fix list ----
export function changeTotal(job: Pick<LinkJob, "asks">) {
  const all = agreedChanges(job);
  return { count: sum(all.map((one) => one.count)), cost: sum(all.map((one) => one.cost)), days: sum(all.map((one) => one.days)), open: all.some((one) => one.unknownCost || one.unknownDays), openDays: all.some((one) => one.unknownDays) };
}
export const changeWords = ({ count, days, open, openDays: noDays }: ReturnType<typeof changeTotal>) => [times(count, "change"), days ? movedWords(days) : noDays ? "" : "no days more", open ? (noDays ? "the days are not all known yet" : "the money is not all known yet") : ""].filter(Boolean).join(", ");
export function fixNumbers(job: Pick<LinkJob, "fixes">, today: string) {
  const good = job.fixes.filter((f) => f.status === "checked" && !f.passed_from);
  return { ...fixCount(job.fixes), late: job.fixes.filter((f) => !isOver(f) && f.due_on && f.due_on < today).length, takes: middle(good.map((f) => { const end = f.talk.filter((t) => t.says === "checked" || t.says === "fixed").at(-1); return end ? age(f.asked_at, end.at) : 0; })) };
}

// ---- The daily log, week by week ----
export const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
/** The last weeks up to this one, also the ones without a page: a gap should be seen. Starts with the first week that has one. */
export function weekRows(weeks: LinkWeek[], today: string, most = 8): (LinkWeek & { perDay: number | null })[] {
  if (!weeks.length) return [];
  const known = new Map(weeks.map((week) => [week.monday, week])), last = mondayOf(today), first = [weeks.map((week) => week.monday).sort()[0], addDays(last, -7 * (most - 1))].sort()[1];
  const rows = [];
  for (let monday = first; monday <= last; monday = addDays(monday, 7)) { const week = known.get(monday) ?? { monday, days: 0, pages: 0, people: 0, hours_lost: 0 }; rows.push({ ...week, perDay: week.days ? Math.round(week.people / week.days) : null }); }
  return rows;
}

// ---- One week on one page. For ourselves with everything this company reads, or to hand out: only what is shared with the whole job, and nothing about who is late, money, questions or safety. ----
export type WeekLine = { key: string; text: string; note: string };
export type WeekPage = { from: string; to: string; running: boolean; short: string[]; done: WeekLine[]; came: WeekLine[]; reached: WeekLine[]; log: { day: string; facts: string; words: WeekLine[] }[]; first: LinkWorry[]; changes: WeekLine[]; waiting: WeekLine[]; fixes: string; hurt: number; ahead: WeekLine[] | null };
/** Weeks that can be looked at: this one, and back to the start of the job, or half a year. */
export function weekChoices(job: LinkJob, now: Date): string[] {
  const today = dayOf(now), last = mondayOf(countedTo(job, today)), start = [mondayOf(job.job.starts_on && job.job.starts_on < today ? job.job.starts_on : addDays(today, -7)), addDays(last, -175)].sort()[1], out: string[] = [];
  for (let monday = last; monday >= start || out.length < 2; monday = addDays(monday, -7)) out.push(monday);
  return out;
}
/** On Monday and Tuesday the start of a job points to the page about last week, when there was one. */
export function summaryDue(job: Pick<LinkJob, "job">, now: Date): boolean {
  const monday = mondayOf(dayOf(now));
  return [1, 2].includes(now.getDay()) && job.job.status === "running" && (!job.job.starts_on || job.job.starts_on < monday);
}
export const weekWords = (monday: string, today: string) => (monday === mondayOf(today) ? "This week so far" : monday === addDays(mondayOf(today), -7) ? "Last week" : `Week of ${dayWords(monday, today)}`);
const cut = (text: string, most: number) => { const one = text.replace(/\s*\n\s*/g, "; ").trim(); return one.length > most ? `${one.slice(0, one.lastIndexOf(" ", most) > most / 2 ? one.lastIndexOf(" ", most) : most)}…` : one; };
export function weekPage(job: LinkJob, pages: LinkDay[], monday: string, now: Date, handOut: boolean): WeekPage {
  const today = dayOf(now), sunday = addDays(monday, 6), nextTo = addDays(monday, 13), current = mondayOf(today);
  const within = (day: string | null | undefined, from = monday, to = sunday) => Boolean(day && day >= from && day <= to), on = (iso: string | null | undefined) => (iso ? dayOf(new Date(iso)) : null);
  const may = (line: { seen_by?: string; mine?: boolean }) => !handOut || line.seen_by === "job";
  const who = (name: string | null) => (handOut ? "" : name ?? ""), note = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · "), date = (day: string) => dayWords(day, today);
  const materials = job.materials.filter(may), work = job.work.filter(may), dates = job.deadlines.filter(may);

  const done = work.filter((w) => w.status === "done" && within(on(w.done_at))).map((w) => ({ key: w.id, text: w.name, note: who(w.company) }));
  const all = deliveries(job, today).filter((one) => one.delivery);
  const came = materials.flatMap((m) => (m.came ?? []).filter((d) => within(on(d.came_at))).map((d) => {
    const known = handOut ? undefined : all.find((one) => one.delivery === d);
    return { day: on(d.came_at)!, key: d.id, text: note(m.name, d.got), note: note(date(on(d.came_at)!), known?.late ? `${daysWords(known.late)} late` : "", !handOut && hasProblem(d) && (d.settled_at ? "problem, settled" : "problem, still open"), d.more_comes && "more to come") };
  })).sort((a, b) => a.day.localeCompare(b.day)).map(({ key, text, note: words }) => ({ key, text, note: words }));
  const reached = dates.filter((d) => within(d.done_on)).map((d) => ({ key: d.id, text: d.name, note: handOut || !d.first_due ? "" : movedWords(daysBetween(d.first_due, d.done_on!)) }));

  // A page is handed on only when its company shared it with the whole job. A partner reads other pages only when that is so.
  const read = pages.filter((page) => page.signed_at && within(page.day) && (!handOut || page.seen_by === "job" || (page.seen_by === undefined && job.seat.side === "partner"))).sort((a, b) => a.day.localeCompare(b.day));
  const log = [...new Set(read.map((page) => page.day))].map((day) => {
    const here = read.filter((page) => page.day === day), sky = here.find((page) => page.sky || page.temperature), people = here.filter((page) => page.people !== null), lost = sum(here.map((page) => page.hours_lost ?? 0));
    return { day, facts: dayFacts({ ...here[0], sky: sky?.sky ?? null, temperature: sky?.temperature ?? null, people: people.length ? sum(people.map((page) => page.people!)) : null, hours_lost: lost || null }).join(", "), words: here.map((page) => ({ key: page.id, text: cut(page.done ?? "", 220), note: note(who(page.company), page.held_up && `Held up: ${cut(page.held_up, 160)}`) })) };
  });
  const lost = sum(read.map((page) => page.hours_lost ?? 0)), people = sum(read.map((page) => page.people ?? 0));

  const mine = handOut ? [] : job.asks.filter(inTalk);
  const changes = mine.filter((a) => a.kind === "change" && a.status === "yes" && within(on(a.answered_at))), waiting = mine.filter((a) => a.status === "open" && dayOf(new Date(a.asked_at)) <= sunday);
  const judged = handOut ? [] : all.filter((one) => within(one.day) && one.late !== null), kept = judged.filter((one) => one.late === 0).length;
  const put = handOut ? 0 : job.fixes.filter((f) => within(on(f.asked_at)) && !f.passed_from).length, good = handOut ? 0 : job.fixes.filter((f) => !f.passed_from && f.talk.some((t) => (t.says === "checked" || (f.mine && f.for_us && t.says === "fixed")) && within(on(t.at)))).length, left = job.fixes.filter((f) => !isOver(f)).length;
  // How things stand now, and what comes next, belong on the newest page only: for an older week nobody knows any more how it looked then.
  const newest = !isDone(job) && monday >= addDays(current, -7), from = monday === current ? today : addDays(monday, 7);
  const ahead = !newest ? null : [
    ...dates.filter((d) => !d.done_on && within(d.due_on, from, nextTo)).map((d) => ({ day: d.due_on, key: `d${d.id}`, text: `Due: ${d.name}`, note: note(date(d.due_on), who(d.company)) })),
    ...materials.filter((m) => !isHere(m) && within(comesOn(m), from, nextTo)).map((m) => ({ day: comesOn(m)!, key: `m${m.id}`, text: `Arrives: ${m.name}`, note: note(date(comesOn(m)!), m.amount) })),
    ...work.filter((w) => w.status !== "done" && w.starts_on && w.starts_on <= nextTo && (w.ends_on ?? w.starts_on) >= from).map((w) => ({ day: w.starts_on! < from ? from : w.starts_on!, key: `w${w.id}`, text: w.name, note: note(within(w.starts_on, from, nextTo) ? `starts ${date(w.starts_on!)}` : "goes on", w.people ? times(w.people, "person", "people") : "", who(w.company)) })),
  ].sort((a, b) => a.day.localeCompare(b.day)).map(({ key, text, note: words }) => ({ key, text, note: words }));
  const short = [
    done.length ? `${times(done.length, "piece")} of work finished.` : "",
    came.length ? `${times(came.length, "delivery", "deliveries")} came${judged.length ? `, ${kept === judged.length ? (kept === 1 ? "on the promised day" : "all as promised") : `${kept} of ${judged.length} as promised`}` : ""}.` : "",
    reached.length ? `${times(reached.length, "date")} reached.` : "",
    people && log.length ? `About ${times(Math.round(people / log.length), "person", "people")} a day on site.` : "",
    lost ? `${upper(hoursWords(lost))} lost.` : "",
  ].filter(Boolean);
  return {
    from: monday, to: sunday, running: monday === current && !isDone(job), short, done, came, reached, log, ahead, first: handOut || !newest ? [] : jobToday(job, now).worries,
    changes: changes.map((a) => ({ key: a.id, text: a.title, note: note((a.mine ? a.to : a.from) ?? gone, `money: ${costWords(a.cost).toLowerCase()}`, `time: ${shiftWords(a.days).toLowerCase()}`) })), waiting: newest ? waiting.map((a) => ({ key: a.id, text: a.title, note: note(a.for_us ? "waits for you" : `waits for ${a.to ?? gone}`, `open for ${daysWords(openDays(a, now))}`) })) : [],
    fixes: put || good || (newest && left && !handOut) ? [put ? `${put} new` : "", good ? `${good} checked and good` : "", newest && left ? `${left} still open` : ""].filter(Boolean).join(", ") : "",
    hurt: handOut ? 0 : read.filter((page) => page.hurt).length,
  };
}
