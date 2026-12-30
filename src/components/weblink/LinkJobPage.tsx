import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapPin, RefreshCw } from "lucide-react";
import { dayOf, isDone, jobHref, jobState, lateChain, leftOpen, sideWords, spanWords, tabsFor, type LinkJob, type LinkTab } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { summaryDue } from "../../lib/webLinkNumbers";
import { JobForm } from "./LinkJobs";
import { AsksWaiting, LinkAsks } from "./LinkAsks";
import { LinkChanges } from "./LinkChanges";
import { LinkCrews } from "./LinkCrews";
import { FixesWaiting, LinkFixes } from "./LinkFixes";
import { LateNews } from "./LinkLate";
import { LinkLog } from "./LinkLog";
import { LinkMaterials } from "./LinkMaterials";
import { LinkMore } from "./LinkMore";
import { LinkNumbers } from "./LinkNumbers";
import { LinkSchedule } from "./LinkSchedule";
import { JobIsDone, LinkToday } from "./LinkToday";
import { LinkWeekPage } from "./LinkWeekPage";
import { useGo } from "./linkGo";
import { GoLink } from "./linkParts";

const tabNames: Record<LinkTab, string> = { today: "Today", materials: "Materials", companies: "Companies and crews", schedule: "Schedule", questions: "Questions and changes", fixes: "Fix list", log: "Daily log", numbers: "Numbers", week: "One week on one page", changes: "What changed", more: "More" };

/** One job. The answer of the database holds exactly what this company may see; every part below draws from it. */
export function LinkJobPage({ api, id, tab, onSeen }: { api: LinkApi; id: string; tab: LinkTab; onSeen: (job: LinkJob | null) => void }) {
  const go = useGo();
  const [job, setJob] = useState<LinkJob | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [error, setError] = useState<{ message: string; gone: boolean } | null>(null);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current; // a slow older answer never replaces a newer one
    setBusy(true);
    const found = await api.job(id);
    if (mine !== asked.current) return;
    setBusy(false); setNow(new Date());
    if (found.ok) { setJob(isDone(found.value) ? { ...found.value, late: [] } : found.value); onSeen(found.value); setError(null); }
    else { const gone = found.hint === "link_not_found"; if (gone) { setJob(null); onSeen(null); } setError({ message: found.message, gone }); }
  }, [api, id, onSeen]);
  useEffect(() => { void load(); }, [load]);
  // On a phone the page stays open all day: coming back to it shows how things are now.
  useEffect(() => {
    const back = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [load]);
  const open = window.location.hash.slice(1);
  const chain = useMemo(() => (job ? lateChain(job, now) : null), [job, now]);
  const ready = Boolean(job);
  useEffect(() => { if (ready && open) document.getElementById(open)?.scrollIntoView({ block: "center" }); }, [ready, open, tab]);
  useEffect(() => { setSaid(""); }, [tab]);

  if (error?.gone) return <section className="portal-shell"><section className="panel panel-wide" data-testid="wl-gone"><h1>This job is not open to you</h1><p className="subtle">It may have been removed, or your company is not on it any more. Ask the company that runs it.</p><div className="client-control-row"><GoLink className="wide-btn" to="/link">Your jobs</GoLink></div></section></section>;
  if (!job || !chain) return <section className="portal-shell">{error ? <div className="auth-error" role="alert">{error.message} <button className="icon-btn" onClick={() => void load()} type="button">Try again</button></div> : <div className="empty-state" role="status">Loading the job…</div>}</section>;

  const allowed = tabsFor(job.seat.side);
  const here = allowed.includes(tab) ? tab : allowed[0];
  const changed = async (words: string) => { setSaid(words); await load(); };
  const parts = { api, chain, job, now, open, onChanged: changed, onStale: load };
  return (
    <section className="portal-shell" data-testid="wl-job">
      <header className={`wl-job-head${here === "week" ? " no-print" : ""}`}>
        <div><h1>{job.job.name}</h1><p className="subtle">{job.job.place ? <><MapPin aria-hidden="true" size={16} /> {job.job.place} · </> : null}{jobState(job.job, dayOf(now))}{job.job.starts_on || job.job.ends_on ? `, ${spanWords(job.job.starts_on, job.job.ends_on, dayOf(now))}` : ""} · {sideWords[job.seat.side].you}</p></div>
        <div className="client-control-row">{job.seat.side === "runner" && job.seat.lead && !changing ? <button className="icon-btn" onClick={() => setChanging(true)} type="button">Change the job</button> : null}<button className="icon-btn" disabled={busy} onClick={() => void load()} type="button"><RefreshCw aria-hidden="true" size={16} /> Refresh</button></div>
      </header>
      {changing ? <section className="panel panel-wide"><JobForm api={api} job={job.job} left={leftOpen(job)} onClose={() => setChanging(false)} onSaved={async () => { setChanging(false); await changed("Saved."); }} /></section> : null}
      {error ? <div className="auth-error" role="alert">{error.message}</div> : null}
      <div aria-live="polite" className="wl-said" role="status">{said ? <div className="auth-success" data-testid="wl-said">{said}</div> : null}</div>
      {isDone(job) && here !== "week" && here !== "more" ? <JobIsDone first={here === allowed[0]} job={job} now={now} /> : null}
      {here === allowed[0] ? <><AsksWaiting job={job} now={now} /><FixesWaiting job={job} now={now} /><LateNews {...parts} /></> : null}
      {here === "today" && allowed.includes("week") && summaryDue(job, now) ? <p className="notice-card wl-week-ready" data-testid="wl-week-ready">Last week is on one page: <GoLink to={jobHref(id, "week")}>read it, print it or hand it out</GoLink>.</p> : null}
      {here === "today" && isDone(job) ? null : here === "today" ? <LinkToday chain={chain} job={job} now={now} /> : here === "materials" ? <LinkMaterials {...parts} /> : here === "companies" ? <LinkCrews {...parts} onLeft={() => go("/link")} /> : here === "schedule" ? <LinkSchedule {...parts} /> : here === "questions" ? <LinkAsks {...parts} /> : here === "fixes" ? <LinkFixes {...parts} /> : here === "log" ? <LinkLog api={api} job={job} now={now} onChanged={changed} /> : here === "numbers" ? <LinkNumbers api={api} job={job} now={now} /> : here === "week" ? <LinkWeekPage api={api} job={job} now={now} /> : here === "more" ? <LinkMore job={job} /> : <LinkChanges api={api} job={job} now={now} />}
      {here !== "changes" && here !== "more" && here !== "week" && allowed.includes("changes") ? <p className="wl-foot"><GoLink className="icon-btn" to={jobHref(id, "changes")}>{tabNames.changes}</GoLink></p> : null}
    </section>
  );
}
