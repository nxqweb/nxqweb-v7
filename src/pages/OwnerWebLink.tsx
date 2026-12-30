import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, HardHat, Search } from "lucide-react";
import { isTestPaymentLink } from "../lib/planPayment";
import { supabase } from "../lib/supabaseClient";
import { createLinkApi, type LinkAnswer, type LinkApi } from "../lib/webLinkApi";
import { webLinkOn } from "../lib/webLinkConfig";
import { answerProblem, jobsWords, onDay, oldPaymentStays, waitingWords, type LinkCompanyRow, type LinkWaiting, type OwnerLinkView } from "../lib/webLinkPlan";
import "../styles/web-link.css";

type Run = (work: Promise<LinkAnswer<OwnerLinkView>>, words: string) => Promise<boolean>;

/** The owner's side of Web Link (docs/WEB_LINK.md): the switch, who asks and who pays, and how many jobs each company may run. What is on a job never shows here. */
export function OwnerWebLink() {
  const api = useMemo(() => (supabase ? createLinkApi(supabase) : null), []);
  const [view, setView] = useState<OwnerLinkView | null>(null);
  const [failed, setFailed] = useState(false);
  const [find, setFind] = useState("");
  const [looked, setLooked] = useState("");
  const [turning, setTurning] = useState(false);
  const [said, setSaid] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (words = "") => {
    const found = api ? await api.owner(words) : null;
    if (found?.ok) { setView(found.value); setLooked(words); setFailed(false); } else setFailed(true);
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const run: Run = async (work, words) => {
    setBusy(true); setError(""); setSaid("");
    const answer = await work;
    if (answer.ok) { setSaid(words); setTurning(false); if (looked) await load(looked); else setView(answer.value); } else { setError(answer.message); if (answer.hint === "link_changed") await load(looked); }
    setBusy(false);
    return answer.ok;
  };
  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="portal-header">
        <div><p className="eyebrow">Owner</p><h1>Web Link</h1><p className="subtle">Companies on the same job. You see who asks and who pays, never what is on a job.</p></div>
        <div className="stat-card"><a className="wide-btn" href="/owner"><ArrowLeft size={16} /> Back to owner</a></div>
      </div>
      {failed ? <div className="auth-error" role="alert" data-testid="owner-link-failed">Web Link could not be loaded. If its part of the database is not there yet, that is normal. <button className="icon-btn" onClick={() => void load(looked)} type="button">Try again</button></div> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div aria-live="polite" className="wl-said" role="status">{said ? <div className="auth-success">{said}</div> : null}</div>
      {!view && !failed ? <div className="empty-state" role="status">Loading…</div> : null}
      {view && api ? <>
        <section className="panel panel-wide wl-ask" data-testid="owner-link-switch">
          <h2>{view.on ? "Web Link is on" : "Web Link is off"}</h2>
          <p>{view.on ? "Companies can make a login, join jobs and ask for a plan." : "Nobody can use it. What companies already typed is kept."}{webLinkOn ? "" : " Its pages are not on the website yet, so nobody finds it either way."}</p>
          {turning ? <div className="client-control-row"><span>{view.on ? "Every company is locked out until you turn it on again." : "Then anybody can sign up."}</span><button className="wide-btn" disabled={busy} onClick={() => void run(api.ownerSwitch(!view.on), view.on ? "Web Link is off." : "Web Link is on.")} type="button">Yes, turn it {view.on ? "off" : "on"}</button><button className="icon-btn" disabled={busy} onClick={() => setTurning(false)} type="button">Leave it</button></div>
            : <div className="client-control-row"><button className={view.on ? "icon-btn" : "wide-btn"} onClick={() => setTurning(true)} type="button">Turn it {view.on ? "off" : "on"}</button></div>}
        </section>
        <h2 className="wl-owner-head">Waiting for you{view.waiting.length ? ` (${view.waiting.length})` : ""}</h2>
        {view.waiting.length ? <ul className="wl-cards" data-testid="owner-link-waiting-list">{view.waiting.map((row) => <li key={row.id}><Waiting api={api} busy={busy} key={`${row.asked_at}${row.offered_at}`} row={row} run={run} /></li>)}</ul> : <div className="empty-state">Nobody waits for a price or a payment check.</div>}
        <section className="panel panel-wide" data-testid="owner-link-companies">
          <div className="panel-title"><HardHat size={20} /><div><h2>Companies</h2><p className="subtle">{view.total} in all, {view.paying} can run jobs of their own. Joining somebody else's job is free.</p></div></div>
          <form className="wl-owner-find" onSubmit={(event) => { event.preventDefault(); void load(find.trim()); }} role="search"><label className="auth-label" htmlFor="wl-find">Find a company</label><div className="client-control-row"><input autoComplete="off" className="auth-input" id="wl-find" maxLength={120} onChange={(event) => setFind(event.target.value)} type="search" value={find} /><button className="icon-btn" type="submit"><Search aria-hidden="true" size={16} /> Find</button>{looked ? <button className="icon-btn" onClick={() => { setFind(""); void load(); }} type="button">Show all</button> : null}</div></form>
          {view.companies.length ? <ul className="wl-work">{view.companies.map((row) => <Company api={api} busy={busy} key={`${row.id}${row.jobs_allowed}`} row={row} run={run} />)}</ul> : <p className="subtle">{looked ? "No company with that name." : "No company yet."}</p>}
          {!looked && view.total > view.companies.length ? <p className="subtle">These are the first {view.companies.length}, the ones with the most jobs on top. Use the search for the others.</p> : null}
        </section>
      </> : null}
    </section></main>
  );
}

function Waiting({ row, api, run, busy }: { row: LinkWaiting; api: LinkApi; run: Run; busy: boolean }) {
  const [writing, setWriting] = useState(Boolean(row.asked_at && !row.offered_at));
  const [jobs, setJobs] = useState(String(row.offer_jobs ?? row.asked_jobs ?? ""));
  const [words, setWords] = useState(row.offer_words ?? "");
  const [url, setUrl] = useState(row.offer_url ?? "");
  const [wrong, setWrong] = useState("");
  const [asking, setAsking] = useState<"" | "drop" | "end" | "open">("");
  const id = `ow-${row.id}`, offered = row.offer_jobs ?? 0, asked = row.asked_at ?? "";
  function answer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = answerProblem(jobs, words, url); setWrong(problem);
    if (!problem) void run(api.ownerAnswer(row.id, asked, Number(jobs), words.trim(), url.trim()), `${row.name} can read your answer now.`);
  }
  return (
    <article aria-label={row.name} className={`panel wl-card wl-ask${row.said_paid_at || row.stop_asked_at ? " is-late" : ""}`}>
      <div className="wl-card-top"><div><h3>{row.name}</h3><p className="subtle">{[row.trade, row.jobs_allowed ? `can run ${jobsWords(row.jobs_allowed)} now` : "no plan yet"].filter(Boolean).join(" · ")}</p></div><span className="wl-owner-chips">{waitingWords(row).map((chip) => <span className={`wl-chip is-${chip.tone}`} key={chip.title}>{chip.title}</span>)}</span></div>
      <dl className="wl-facts">
        {row.asked_jobs ? <div><dt>Asks for</dt><dd>{jobsWords(row.asked_jobs)} at the same time</dd></div> : null}
        {row.asked_at ? <div><dt>Asked</dt><dd>{onDay(row.asked_at)}</dd></div> : null}
        {row.said_paid_at ? <div><dt>Says they paid</dt><dd>{onDay(row.said_paid_at)}</dd></div> : null}
        {row.stop_asked_at ? <div><dt>Wants to stop since</dt><dd>{onDay(row.stop_asked_at)}</dd></div> : null}
      </dl>
      {row.email ? <p className="wl-owner-mail">Write to <a href={`mailto:${row.email}`}>{row.email}</a></p> : null}
      {row.asked_note ? <p className="wl-own">{row.asked_note}</p> : null}
      {row.offered_at && !writing ? <div className="wl-late-note"><small>Your answer of {onDay(row.offered_at)}, for {jobsWords(offered)}{row.offer_url ? isTestPaymentLink(row.offer_url) ? ", with a test payment link that takes no real money" : ", with a payment link" : ", without a payment link"}</small><p className="wl-owner-words">{row.offer_words}</p></div> : null}
      {oldPaymentStays(row) && !row.stop_asked_at ? <p className="subtle">They have a plan already. When the new payment runs, end the old one in Stripe, or they pay twice.</p> : null}
      {writing ? (
        <form className="wl-form" noValidate onSubmit={answer}>
          {wrong ? <div className="auth-error" role="alert">{wrong}</div> : null}
          <div className="wl-fields">
            <div className="wl-field"><label className="auth-label" htmlFor={`${id}-jobs`}>Jobs in your offer</label><input autoComplete="off" className="auth-input" id={`${id}-jobs`} inputMode="numeric" maxLength={4} onChange={(event) => setJobs(event.target.value)} type="text" value={jobs} /></div>
            <div className="wl-field"><label className="auth-label" htmlFor={`${id}-url`}>Stripe payment link (you can leave this empty)</label><input autoComplete="off" className="auth-input" id={`${id}-url`} inputMode="url" maxLength={160} onChange={(event) => setUrl(event.target.value)} placeholder="https://buy.stripe.com/..." type="text" value={url} /></div>
          </div>
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-words`}>Your answer, with the price</label><textarea className="auth-input" id={`${id}-words`} maxLength={1000} onChange={(event) => setWords(event.target.value)} placeholder="What it costs a month, plus tax, and how to pay if there is no link." rows={4} value={words} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">Send this answer</button>{row.offered_at ? <button className="icon-btn" disabled={busy} onClick={() => { setWriting(false); setWrong(""); }} type="button">Leave it as it is</button> : null}</div>
        </form>
      ) : null}
      {asking ? <div className="client-control-row"><span>{asking === "end" ? "First end their payment in Stripe. Jobs that run stay open, new ones don't start." : asking === "open" ? `Only if the money is really there. ${row.name} can then run ${jobsWords(offered)}.` : `${row.name} sees no answer. Write to them first if they should know why.`}</span>
          <button className="wide-btn" disabled={busy} onClick={() => void run(asking === "end" ? api.ownerJobs(row.id, 0) : asking === "open" ? api.ownerJobs(row.id, offered, asked) : api.ownerJobs(row.id, row.jobs_allowed, asked), asking === "end" ? `The plan of ${row.name} has ended.` : asking === "open" ? `${row.name} can run ${jobsWords(offered)} now.` : `${row.name} is off the list.`).then(() => setAsking(""))} type="button">{asking === "end" ? "The payment is stopped, end the plan" : asking === "open" ? "The money is there, open the jobs" : "Take it off the list"}</button><button className="icon-btn" disabled={busy} onClick={() => setAsking("")} type="button">Go back</button></div>
        : writing && !row.stop_asked_at ? (row.offered_at ? null : <div className="client-control-row"><button className="icon-btn" disabled={busy} onClick={() => setAsking("drop")} type="button">Close without an offer</button></div>) : (
          <div className="client-control-row">
            {row.offered_at ? <button className={row.said_paid_at ? "wide-btn" : "icon-btn"} disabled={busy} onClick={() => setAsking("open")} type="button">Money arrived: open {jobsWords(offered)}</button> : null}
            {row.stop_asked_at ? <button className="wide-btn" disabled={busy} onClick={() => setAsking("end")} type="button">End their plan</button> : null}
            {row.offered_at && !writing ? <button className="icon-btn" disabled={busy} onClick={() => setWriting(true)} type="button">Change your answer</button> : null}
            {row.asked_at && !row.said_paid_at ? <button className="icon-btn" disabled={busy} onClick={() => setAsking("drop")} type="button">Close without an offer</button> : null}
          </div>)}
    </article>
  );
}

function Company({ row, api, run, busy }: { row: LinkCompanyRow; api: LinkApi; run: Run; busy: boolean }) {
  const [jobs, setJobs] = useState(String(row.jobs_allowed));
  const clean = jobs.trim(), number = /^\d{1,4}$/.test(clean) && Number(clean) <= 1000 ? Number(clean) : null;
  return (
    <li><div className="wl-work-top"><span><strong>{row.name}</strong><small>{[row.trade, `${row.people} ${row.people === 1 ? "person" : "people"}`, `${jobsWords(row.jobs_running)} running`, row.since ? `plan since ${onDay(row.since)}` : `here since ${onDay(row.created_at)}`].filter(Boolean).join(" · ")}</small></span>
      <form className="client-control-row wl-owner-jobs" noValidate onSubmit={(event) => { event.preventDefault(); if (number !== null) void run(api.ownerJobs(row.id, number), `${row.name} can run ${number ? jobsWords(number) : "no jobs of its own"} now.`); }}><label htmlFor={`ow-c-${row.id}`}>Jobs<span className="sr-only"> {row.name} may run</span></label><input autoComplete="off" className="auth-input" id={`ow-c-${row.id}`} inputMode="numeric" maxLength={4} onChange={(event) => setJobs(event.target.value)} type="text" value={jobs} />
        <button aria-label={`Save the number of jobs for ${row.name}`} className="icon-btn" disabled={busy || number === null || number === row.jobs_allowed} type="submit">Save</button></form></div></li>
  );
}
