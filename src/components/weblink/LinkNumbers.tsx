import { useCallback, useEffect, useState } from "react";
import { FileText } from "lucide-react";
import { dayOf, dayWords, daysWords, jobHref, upper, type LinkJob, type LinkWeek } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { between, costWords } from "../../lib/webLinkAsks";
import { hoursWords } from "../../lib/webLinkDays";
import { answerWords, answers, bySupplier, changeTotal, deliveries, enough, fixNumbers, lastDate, movedDates, movedWords, openDays, times, weekRows, weekWords, type SupplierRow } from "../../lib/webLinkNumbers";
import { GoLink, ToneChip } from "./linkParts";

/** How the job is doing, in numbers this company may read. The week by week part comes from the daily log and has its own place in the database. */
export function LinkNumbers({ api, job, now }: { api: LinkApi; job: LinkJob; now: Date }) {
  const today = dayOf(now), jobId = job.job.id;
  const [weeks, setWeeks] = useState<LinkWeek[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => { const found = await api.weeks(jobId); if (found.ok) { setWeeks(found.value); setError(""); } else setError(found.message); }, [api, jobId]);
  useEffect(() => { void load(); }, [load, now]);
  const all = deliveries(job, today), rows = bySupplier(all), judged = rows.reduce((sum, row) => sum + row.judged, 0), kept = rows.reduce((sum, row) => sum + row.asPromised, 0), out = rows.reduce((sum, row) => sum + row.stillOut, 0);
  const dates = movedDates(job, today), last = lastDate(dates), moved = dates.filter((one) => one.days !== 0).sort((a, b) => Math.abs(b.days) - Math.abs(a.days));
  const talk = answers(job, now), changes = changeTotal(job), fixes = fixNumbers(job, today), weekly = weekRows(weeks ?? [], today), most = Math.max(...weekly.map((week) => week.hours_lost), 1);
  const tiles = [
    { key: "came", label: "Came as promised", value: judged ? `${kept} of ${judged}` : "None yet", note: out ? `${out} still out and late` : judged ? "Counted from the first promise" : "Counts once something was due" },
    { key: "last", label: "Last date of the plan", value: last ? movedWords(last.days) : "No date yet", note: last ? `${last.deadline.name}, ${last.deadline.done_on ? "done" : "now"} ${dayWords(last.now, today)}` : "Add it under Schedule" },
    { key: "asks", label: "Waiting for an answer", value: String(talk.open.length), note: talk.oldest === null ? "Nothing open" : talk.oldest ? `The oldest for ${daysWords(talk.oldest)}` : "All from today" },
    { key: "changes", label: "Changes you agreed to", value: changes.count ? costWords(changes.cost) : "None", note: changes.count ? `${times(changes.count, "change")}, ${changes.days ? movedWords(changes.days) : "no days more"}${changes.open ? ", not all known yet" : ""}` : "Nothing on top of the plan" },
    { key: "fixes", label: "Fix list done", value: fixes.all ? `${fixes.good} of ${fixes.all}` : "Empty", note: fixes.late ? `${fixes.late} past their day` : fixes.takes === null ? "Nothing checked yet" : fixes.takes ? `Fixed after about ${daysWords(fixes.takes)}` : "Mostly fixed the same day" },
  ];
  return (
    <>
      <div className="panel wl-head"><div><h2>Numbers</h2><p className="subtle">From what everybody typed on this job. Only what you may see anyway.</p></div><div className="client-control-row"><GoLink className="icon-btn" to={jobHref(jobId, "week")}><FileText aria-hidden="true" size={16} /> One week on one page</GoLink></div></div>
      <ul aria-label="The job in numbers" className="wl-tiles" data-testid="wl-numbers">{tiles.map((tile) => <li className="panel wl-tile" key={tile.key}><span>{tile.label}</span><strong className={tile.value.length > 8 ? "is-words" : undefined}>{tile.value}</strong><small>{tile.note}</small></li>)}</ul>
      <section aria-labelledby="wl-punctual" className="panel panel-wide" data-testid="wl-punctual"><h2 id="wl-punctual">Who delivers as promised</h2>
        {rows.length ? <ul className="wl-list">{rows.map((row) => <Supplier key={row.name} row={row} />)}</ul> : <p className="subtle">Nothing was signed for yet. Every delivery you sign for counts here.</p>}
        {rows.length ? <p className="subtle">On time means: here on the day that was promised first, or on the day it was needed if nobody promised one. What is still out after that day counts as late. Under three deliveries it says little about a company.</p> : null}
      </section>
      <section aria-labelledby="wl-moved" className="panel panel-wide" data-testid="wl-moved"><h2 id="wl-moved">Dates that moved</h2>
        {moved.length ? <ul className="wl-list">{moved.slice(0, 8).map((one) => <li className="wl-number-row" key={one.deadline.id}><span><strong>{one.deadline.name}</strong><small>First planned for {dayWords(one.first, today)}, {one.deadline.done_on ? "done" : one.deadline.due_on < today ? "still open" : "now"} {one.deadline.done_on || one.deadline.due_on >= today ? dayWords(one.now, today) : "today"}</small></span><ToneChip tone={one.days > 0 ? "risk" : "done"}>{movedWords(one.days)}</ToneChip></li>)}</ul> : <p className="subtle">{dates.length ? "Every date stands as it was first planned." : "No dates yet. Add the ones that count under Schedule."}</p>}
        {moved.length > 8 ? <p className="subtle">And {moved.length - 8} more that moved less.</p> : null}
        {dates.length ? <p className="subtle">First planned is the day as it stood when the job started, or one day after somebody typed it.</p> : null}
      </section>
      <section aria-labelledby="wl-answers" className="panel panel-wide" data-testid="wl-answers"><h2 id="wl-answers">Waiting the longest</h2>
        {talk.open.length ? <ul className="wl-list">{talk.open.slice(0, 5).map((a) => <li className="wl-number-row" key={a.id}><span><strong>{a.title}</strong><small>{between(a)}</small></span><ToneChip tone={openDays(a, now) > 7 ? "risk" : "fine"}>{openDays(a, now) ? daysWords(openDays(a, now)) : "Since today"}</ToneChip></li>)}</ul> : <p className="subtle">No question and no change is waiting.</p>}
        {answerWords(talk) ? <p className="subtle">{answerWords(talk)}</p> : null}
      </section>
      <section aria-labelledby="wl-weekly" className="panel panel-wide" data-testid="wl-weekly"><h2 id="wl-weekly">Hours lost, week by week</h2>
        {error ? <div className="auth-error" role="alert">{error} <button className="icon-btn" onClick={() => void load()} type="button">Try again</button></div> : !weeks ? <p className="subtle" role="status">Loading…</p> : weekly.length ? <ul className="wl-list">{weekly.map((week) => (
          <li className="wl-week-row" key={week.monday}><span>{weekWords(week.monday, today)}</span><span aria-hidden="true" className="wl-week-bar"><span style={{ width: `${(week.hours_lost / most) * 100}%` }} /></span><strong>{week.pages ? week.hours_lost ? hoursWords(week.hours_lost) : "None" : "No pages"}</strong><small>{week.perDay ? `${times(week.perDay, "person", "people")} a day` : ""}</small></li>))}</ul> : <p className="subtle">No page of the daily log was handed in yet.</p>}
        {weekly.length ? <p className="subtle">From the daily log. The hours of all companies are added up, so one rainy morning can count for each of them.</p> : null}
      </section>
    </>
  );
}

function Supplier({ row }: { row: SupplierRow }) {
  const facts = [row.daysLate ? `Late ones by about ${daysWords(row.daysLate)}` : "", row.stillOut ? `${row.stillOut} still out` : "", row.afterNeeded ? `${row.afterNeeded} after the day it was needed` : "", row.problems ? `${times(row.problems, "delivery", "deliveries")} with something wrong` : "", row.judged && !enough(row) ? "too few to judge" : ""].filter(Boolean).join(", ");
  return (
    <li className="wl-number-row"><span><strong>{row.name}</strong><small>{upper(facts) || "Nothing late, nothing wrong"}</small></span><b>{row.judged ? `${row.asPromised} of ${row.judged} as promised` : "No day to compare with"}</b>
      {row.judged ? <span aria-hidden="true" className="wl-bar-line"><span style={{ width: `${(row.asPromised / row.judged) * 100}%` }} /></span> : null}</li>
  );
}
