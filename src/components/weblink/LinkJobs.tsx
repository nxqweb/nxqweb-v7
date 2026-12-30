import { useCallback, useEffect, useState } from "react";
import { BriefcaseBusiness, ChevronRight, Plus } from "lucide-react";
import { dayOf, jobHref, jobState, jobWords, sideWords, spanWords, tabsFor, upper, type LinkJobHead, type LinkJobRow, type LinkMe } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { useGo } from "./linkGo";
import { GoLink } from "./linkParts";

/** Every job this company is on, and the start of a new one. */
export function LinkJobs({ api, me, onMe }: { api: LinkApi; me: LinkMe; onMe: () => Promise<void> }) {
  const go = useGo();
  const [jobs, setJobs] = useState<LinkJobRow[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useCallback(async () => { const found = await api.jobs(); if (found.ok) { setJobs(found.value); setError(""); } else setError(found.message); }, [api]);
  useEffect(() => { void load(); }, [load]);
  const today = dayOf(new Date());
  const allowed = me.company?.jobs_allowed ?? 0, running = me.company?.jobs_running ?? 0;
  const mayStart = me.me?.role === "lead" && allowed > running;
  return (
    <section className="portal-shell">
      <div className="panel-title"><BriefcaseBusiness size={22} /><div><h1>Your jobs</h1><p className="subtle">Every job {me.company?.name} is on. Open one to see what comes today and what is late.</p></div></div>
      {me.plan_news ? <p className="notice-card" data-testid="wl-offer-here">We answered you: <GoLink to="/link/plan">look at your offer</GoLink>.</p> : null}
      {error ? <div className="auth-error" role="alert">{error} <button className="icon-btn" onClick={() => void load()} type="button">Try again</button></div> : null}
      {!jobs && !error ? <div className="empty-state" role="status">Loading…</div> : null}
      {mayStart && !adding ? <button className="wide-btn wl-new-job" onClick={() => setAdding(true)} type="button"><Plus size={18} /> Start a job</button> : null}
      {adding ? <section className="panel panel-wide"><h2>A new job</h2><JobForm api={api} job={null} onClose={() => setAdding(false)} onSaved={async (id) => { await onMe(); go(jobHref(id)); }} /></section> : null}
      {jobs && !jobs.length && !adding ? <div className="empty-state" data-testid="wl-no-jobs">No jobs yet. {mayStart ? "Start your first one, then invite the companies you work with." : "When a company invites yours, open their link here and the job shows up."}</div> : null}
      {jobs?.length ? <ul className="wl-cards" data-testid="wl-jobs">{jobs.map((job) => (
        <li key={job.id}><GoLink className="panel wl-job" to={jobHref(job.id, tabsFor(job.side)[0])}><span><strong>{job.name}</strong><small>{[job.place, upper(spanWords(job.starts_on, job.ends_on, today))].filter(Boolean).join(" · ")}</small><small>{job.side === "runner" ? sideWords.runner.label : `${sideWords[job.side].label} for ${job.runner ?? "another company"}`}</small></span>{job.late_news ? <span className="wl-chip is-late" data-testid="wl-job-late">{job.late_news} running late</span> : null}{job.asks + job.fixes ? <span className="wl-chip is-risk" data-testid="wl-job-asks">{job.asks + job.fixes} waiting for you</span> : null}<span className={`wl-chip${job.status === "done" ? " is-done" : ""}`}>{jobState(job, today)}</span><ChevronRight aria-hidden="true" size={20} /></GoLink></li>
      ))}</ul> : null}
      {jobs && !mayStart && me.me?.role === "lead" ? <p className="notice-card" data-testid="wl-no-own-jobs">{allowed ? <>All jobs of your plan are running. Mark one as done to start another, or <GoLink to="/link/plan">change your plan</GoLink>.</> : running ? <>You have no plan now. The jobs you already run stay open. To start another, <GoLink to="/link/plan">choose a plan</GoLink>.</> : <>Joining a job you are invited to is free. To run jobs of your own, <GoLink to="/link/plan">choose a plan</GoLink>.</>}</p> : null}
    </section>
  );
}

/** The name, place and days of a job. Also used to change one. left: what is still open, said before the job is marked as done. */
export function JobForm({ api, job, left = "", onClose, onSaved }: { api: LinkApi; left?: string; job: (LinkJobHead & { version: number }) | null; onClose: () => void; onSaved: (id: string) => Promise<void> | void }) {
  const [form, setForm] = useState({ name: job?.name ?? "", place: job?.place ?? "", starts_on: job?.starts_on ?? "", ends_on: job?.ends_on ?? "", status: job?.status ?? "running" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm((before) => ({ ...before, [key]: event.target.value }));
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.name.trim()) { setError("Type a name for the job."); return; }
    if (form.starts_on && form.ends_on && form.ends_on < form.starts_on) { setError("The last day is before the first day."); return; }
    setBusy(true); setError("");
    const saved = await api.saveJob(job?.id ?? null, { ...form, ...(job ? { version: job.version } : {}) });
    setBusy(false);
    if (saved.ok) await onSaved(saved.value); else setError(saved.message);
  }
  return (
    <form className="wl-form" data-testid="wl-job-form" noValidate onSubmit={(event) => void save(event)}>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor="wl-job-name">Name of the job</label><input autoComplete="off" className="auth-input" id="wl-job-name" maxLength={160} onChange={set("name")} type="text" value={form.name} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor="wl-job-place">Where it is</label><input autoComplete="off" className="auth-input" id="wl-job-place" maxLength={240} onChange={set("place")} type="text" value={form.place} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor="wl-job-from">First day</label><input className="auth-input" id="wl-job-from" onChange={set("starts_on")} type="date" value={form.starts_on} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor="wl-job-to">Last day</label><input className="auth-input" id="wl-job-to" onChange={set("ends_on")} type="date" value={form.ends_on} /></div>
        {job ? <div className="wl-field"><label className="auth-label" htmlFor="wl-job-status">Where it stands</label><select className="auth-input" id="wl-job-status" onChange={set("status")} value={form.status}>{Object.entries(jobWords).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div> : null}
      </div>
      {job && job.status !== "done" && form.status === "done" ? <p className="notice-card" data-testid="wl-will-close">{left ? `Still open: ${left}. ` : ""}Once the job is done, nobody can change its materials, work and dates any more. Questions, changes and the fix list stay open, and it no longer counts as a running job of your plan. You can open it again.</p> : null}
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : job ? "Save" : "Start this job"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button></div>
    </form>
  );
}
