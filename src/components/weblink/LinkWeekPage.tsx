import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { addDays, dayOf, isDone, jobHref, upper, type LinkDay, type LinkJob } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { times, weekChoices, weekPage, weekWords, type WeekLine } from "../../lib/webLinkNumbers";
import { GoLink, ToneChip } from "./linkParts";

/** One week on one page: for the boss, or for the client. Nothing is sent and nothing is kept, it is printed or saved as a PDF by the browser. */
export function LinkWeekPage({ api, job, now }: { api: LinkApi; job: LinkJob; now: Date }) {
  const today = dayOf(now), jobId = job.job.id, choices = useMemo(() => weekChoices(job, now), [job, now]);
  const [monday, setMonday] = useState(choices[isDone(job) ? 0 : 1]);
  const [handOut, setHandOut] = useState(false);
  const [words, setWords] = useState("");
  const [log, setLog] = useState<{ monday: string; pages: LinkDay[] } | null>(null);
  const [error, setError] = useState("");
  // Fourteen days with a page come at once, so one look holds the whole week.
  const load = useCallback(async (still: () => boolean) => { const found = await api.days(jobId, addDays(monday, 6)); if (!still()) return; if (found.ok) { setLog({ monday, pages: found.value.pages }); setError(""); } else setError(found.message); }, [api, jobId, monday]);
  useEffect(() => { let here = true; void load(() => here); return () => { here = false; }; }, [load, now]);
  const ready = log?.monday === monday, page = weekPage(job, ready ? log.pages : [], monday, now, handOut), us = job.companies.find((company) => company.mine)?.name ?? "";
  const list = (title: string, lines: WeekLine[], empty = "") => lines.length || empty ? <section><h3>{title}</h3>{lines.length ? <ul>{lines.map((line) => <li key={line.key}><strong>{line.text}</strong>{line.note ? <small>{line.note}</small> : null}</li>)}</ul> : <p>{empty}</p>}</section> : null;
  return (
    <>
      <section aria-labelledby="wl-week-pick" className="panel panel-wide no-print wl-form"><h2 id="wl-week-pick">One week on one page</h2>
        <div className="wl-fields">
          <div className="wl-field"><label className="auth-label" htmlFor="wl-week">Which week</label><select className="auth-input" id="wl-week" onChange={(event) => setMonday(event.target.value)} value={monday}>{choices.map((choice) => <option key={choice} value={choice}>{weekWords(choice, today)}</option>)}</select></div>
          <div className="wl-field"><label className="auth-label" htmlFor="wl-week-for">Who reads it</label><select className="auth-input" id="wl-week-for" onChange={(event) => setHandOut(event.target.value === "out")} value={handOut ? "out" : "us"}><option value="us">Our own company</option><option value="out">Somebody else</option></select></div>
          <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor="wl-week-words">Something to add on top</label><textarea className="auth-input" id="wl-week-words" maxLength={1500} onChange={(event) => setWords(event.target.value)} rows={3} value={words} /></div>
        </div>
        <p className="subtle" data-testid="wl-week-for-words">{handOut ? "For the client, for example. Holds only what is shared with the whole job. Left out: names of companies, late materials, money, questions, the fix list and anything about safety. Say yourself what the reader should know about delays." : "Holds everything your company reads on this job, also money. Pick the other kind before you give it to anybody."} Nothing is sent or kept.</p>
        <div className="client-control-row"><button className="wide-btn" disabled={!ready} onClick={() => window.print()} type="button"><Printer aria-hidden="true" size={18} /> Print or save as PDF</button><GoLink className="icon-btn" to={jobHref(jobId, "numbers")}>Numbers</GoLink></div>
        {error ? <div className="auth-error" role="alert">{error} <button className="icon-btn" onClick={() => void load(() => true)} type="button">Try again</button></div> : null}
      </section>
      {!ready ? error ? null : <div className="empty-state no-print" role="status">Loading…</div> : (
        <article aria-labelledby="wl-report" className="panel panel-wide wl-report" data-testid="wl-report">
          <header><h2 id="wl-report">{job.job.name}</h2><p>{[job.job.place, `${upper(range(page.from))} to ${range(page.to)}`, page.running ? "still running" : "", us ? `written by ${us}` : ""].filter(Boolean).join(" · ")}{handOut ? null : <> <span className="wl-chip">Only for {us || "us"}</span></>}</p></header>
          {words.trim() ? <p className="wl-report-words">{words.trim()}</p> : null}
          <p className="wl-report-short"><strong>{page.short.join(" ") || "Nothing was written down for this week."}</strong></p>
          {page.first.length ? <section><h3>Late or close to it</h3><ul>{page.first.slice(0, 8).map((w) => <li key={w.key}><strong>{w.title}</strong> <ToneChip tone={w.tone} /><small>{w.why}</small></li>)}</ul>{page.first.length > 8 ? <p>And {page.first.length - 8} more.</p> : null}</section> : null}
          {list("Finished", page.done)}
          {list("What came", page.came)}
          {list("Dates reached", page.reached)}
          {page.log.length ? <section><h3>Day by day</h3>{page.log.map((day) => <div className="wl-report-day" key={day.day}><h4>{range(day.day, true)}{day.facts ? <span>{day.facts}</span> : null}</h4>{day.words.map((line) => <p key={line.key}>{line.text}{line.note ? <small>{line.note}</small> : null}</p>)}</div>)}</section> : null}
          {page.hurt ? <p><strong>Safety:</strong> {times(page.hurt, "page")} of the daily log {page.hurt === 1 ? "says" : "say"} that somebody was hurt or it was close. Read them in the log.</p> : null}
          {list("Changes both sides agreed to", page.changes)}
          {list("Waiting for an answer", page.waiting)}
          {page.fixes ? <section><h3>Fix list</h3><p>{upper(page.fixes)}.</p></section> : null}
          {page.ahead ? list(page.running ? "What comes next" : "This week", page.ahead, "Nothing is planned yet.") : null}
          <footer><small>From what the companies typed on this job, as of {range(today)}.</small></footer>
        </article>
      )}
    </>
  );
}
const range = (day: string, weekday = false) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", weekday ? { weekday: "long", month: "short", day: "numeric" } : { month: "long", day: "numeric" });
