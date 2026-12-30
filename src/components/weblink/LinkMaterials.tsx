import { useState } from "react";
import { MessageCircleQuestion, PackagePlus, Search, Truck } from "lucide-react";
import { arrivalWords, dayOf, dayWords, guessArrival, isDone, isHere, jobHref, lateNews, lineRight, materialTone, materialWords, nextStep, rightAt, type LateChain, type LinkJob, type LinkMaterial } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { LineForm } from "./LineForm";
import { HoldsUp, LateNote, RunningLate } from "./LinkLate";
import { Came, SignFor } from "./LinkSign";
import { GoLink, ToneChip } from "./linkParts";

type Show = "open" | "late" | "road" | "here" | "all";
const shows: { key: Show; label: string }[] = [{ key: "open", label: "Not here yet" }, { key: "late", label: "Late or at risk" }, { key: "road", label: "On the way" }, { key: "here", label: "On site" }, { key: "all", label: "All" }];

export function LinkMaterials({ api, chain, job, now, open, onChanged, onStale }: { api: LinkApi; chain: LateChain; job: LinkJob; now: Date; open: string; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const [show, setShow] = useState<Show>(open ? "all" : "open");
  const [find, setFind] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(open);
  const [count, setCount] = useState(60);
  const side = job.seat.side;
  const fits = (m: LinkMaterial, which: Show) => which === "all" || (which === "open" ? !isHere(m) : which === "here" ? m.status === "on_site" : which === "road" ? m.status === "on_the_way" : !isDone(job) && ["late", "risk"].includes(materialTone(m, now, lateNews(job, m.id)).tone));
  const many = job.materials.length > 4;
  const words = find.trim().toLowerCase();
  const list = job.materials.filter((m) => (!many || fits(m, show)) && (!words || [m.name, m.company, m.amount, m.spot].some((text) => text?.toLowerCase().includes(words))));
  const finish = async (said: string) => { setAdding(false); setEditing(""); await onChanged(said); };
  const filters = <>
    <div aria-label="Which materials" className="wl-filters" role="group">{shows.map((item) => <button aria-pressed={show === item.key} className="icon-btn" key={item.key} onClick={() => { setShow(item.key); setCount(60); }} type="button">{item.label} <span>{job.materials.filter((m) => fits(m, item.key)).length}</span></button>)}</div>
    {job.materials.length > 8 ? <label className="wl-find"><Search aria-hidden="true" size={18} /><span className="sr-only">Find a material</span><input className="auth-input" onChange={(event) => { setFind(event.target.value); setCount(60); }} placeholder="Find by name, company or place" type="search" value={find} /></label> : null}
  </>;
  return (
    <>
      <div className="panel wl-head">
        <h2>{side === "supplier" ? "What you bring" : "Materials"}</h2>
        {side !== "supplier" && !isDone(job) && !adding ? <button className="wide-btn" onClick={() => { setAdding(true); setEditing(""); }} type="button"><PackagePlus size={18} /> Add a material</button> : null}
        {many ? filters : null}
      </div>
      {adding ? <section className="panel panel-wide"><h3>A new material</h3><LineForm api={api} job={job} kind="material" line={null} onClose={() => setAdding(false)} onDone={finish} /></section> : null}
      {!job.materials.length ? <div className="empty-state" data-testid="wl-no-materials">{side === "supplier" ? "Nothing is waiting for you on this job right now." : "No materials yet. Add what the job needs, when it is needed, and who brings it."}</div> : null}
      {job.materials.length && !list.length ? <div className="empty-state" role="status">Nothing here. Pick another group above.</div> : null}
      <ul className="wl-cards" data-testid="wl-materials">
        {list.slice(0, count).map((m) => <Material onStale={onStale} api={api} chain={chain} editing={editing === m.id} job={job} key={m.id} m={m} now={now} onEdit={(on) => { setAdding(false); setEditing(on ? m.id : ""); }} onDone={finish} />)}
      </ul>
      {list.length > count ? <button className="icon-btn" onClick={() => setCount(count + 60)} type="button">Show {Math.min(60, list.length - count)} more</button> : null}
    </>
  );
}

function Material({ api, chain, editing, job, m, now, onDone, onEdit, onStale }: { api: LinkApi; chain: LateChain; onStale: () => Promise<void>; editing: boolean; job: LinkJob; m: LinkMaterial; now: Date; onDone: (said: string) => Promise<void>; onEdit: (on: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState("");
  const today = dayOf(now);
  const { tone, why, told } = isDone(job) ? { tone: "fine" as const, why: "", told: false } : materialTone(m, now, lateNews(job, m.id));
  const right = rightAt(job, m);
  const step = nextStep(m, right);
  const brings = job.companies.find((company) => company.id === m.supplier_id);
  const waits = job.work.find((work) => work.id === m.holds_up) ?? job.work.find((work) => work.waits_for === m.id && work.status !== "done");
  async function go(details: Record<string, unknown>, said: string) {
    setBusy(true); setError("");
    const saved = await api.save("material", job.job.id, m.id, { ...details, version: m.version });
    setBusy(false);
    if (saved.ok) { setLeaving(false); await onDone(said); } else { setError(saved.message); if (saved.hint === "link_changed") await onStale(); }
  }
  const facts = [
    m.needed_by ? ["Needed", dayWords(m.needed_by, today)] : null,
    lateNews(job, m.id)?.day_open ? null : m.status === "on_the_way" && m.arrives_at ? ["Arrives", arrivalWords(m, today)] : m.promised_for && !isHere(m) ? ["Promised", dayWords(m.promised_for, today)] : null,
    m.status === "on_the_way" && (m.miles !== null || m.left_from) ? ["On the road", [m.miles !== null ? `${m.miles} miles` : "", m.left_from ? `from ${m.left_from}` : ""].filter(Boolean).join(" ")] : null,
    m.spot ? ["Where on site", m.spot] : null,
    brings ? ["Brought by", brings.mine ? "you" : brings.name] : null,
    waits && !isHere(m) ? ["Waiting for it", `${waits.name} (${waits.company})`] : null,
  ].filter((fact): fact is [string, string] => Boolean(fact));
  return (
    <li className={`panel wl-card is-${tone}`} data-testid="wl-material" id={m.id}>
      <div className="wl-card-top"><div><h3>{m.name}</h3><p className="subtle">{[m.amount, m.mine ? "your company" : m.company, m.seen_by === "own" ? "only your company sees this" : m.seen_by === "runner" ? "not shared with everybody" : ""].filter(Boolean).join(" · ")}</p></div><span className="wl-chip">{materialWords[m.status]}</span></div>
      {why && !told ? <p className={`wl-why is-${tone}`}><ToneChip tone={tone} /> {why}.</p> : null}
      <LateNote id={m.id} job={job} now={now} />
      <HoldsUp held={chain.held("material", m.id)} />
      {facts.length ? <dl className="wl-facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null}
      <Came api={api} job={job} m={m} now={now} onDone={async (said) => { setError(""); await onDone(said); }} onRefused={async (message) => { setError(message); await onStale(); }} takes={lineRight(job.seat.side, m) === "all"} />
      {m.note && !editing ? <p className="wl-own"><strong>Your note:</strong> {m.note}</p> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {editing ? <LineForm api={api} job={job} kind="material" line={m} onClose={() => onEdit(false)} onDone={onDone} onStale={onStale} /> : leaving ? <Leaving busy={busy} m={m} onClose={() => setLeaving(false)} onSend={(details) => void go(details, `${m.name} is on the way.`)} /> : signing ? <SignFor api={api} job={job} m={m} onClose={() => setSigning(false)} onDone={async (said) => { setSigning(false); await onDone(said); }} onStale={onStale} /> : (
        <div className="client-control-row">
          {step ? <button aria-label={`${step.label}: ${m.name}`} className="icon-btn" disabled={busy} onClick={() => (step.to === "on_the_way" ? setLeaving(true) : step.to === "on_site" ? setSigning(true) : void go({ status: step.to }, `${m.name}: ${materialWords[step.to].toLowerCase()}.`))} type="button">{step.to === "on_the_way" ? <Truck size={16} /> : null} {step.label}</button> : null}
          {!isHere(m) && right === "all" && m.status !== "on_the_way" ? <button aria-label={`It is here: ${m.name}`} className="icon-btn" disabled={busy} onClick={() => setSigning(true)} type="button">It is here</button> : null}
          <RunningLate api={api} job={job} kind="material" line={m} now={now} onDone={onDone} onStale={onStale} />
          <button aria-label={`${right === "none" ? "Your own note at" : "Change"} ${m.name}`} className="icon-btn" disabled={busy} onClick={() => onEdit(true)} type="button">{right === "none" ? "Your own note" : "Change"}</button>
          {job.companies.some((company) => company.ask) && m.seen_by !== "own" ? <GoLink className="icon-btn" label={`Ask about ${m.name}`} to={`${jobHref(job.job.id, "questions")}#about-material:${m.id}`}><MessageCircleQuestion aria-hidden="true" size={16} /> Ask</GoLink> : null}
        </div>
      )}
    </li>
  );
}

const localNow = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

/** "It is on the way": where from and how many miles, and the arrival works itself out. Everything here can stay empty. */
function Leaving({ busy, m, onClose, onSend }: { busy: boolean; m: LinkMaterial; onClose: () => void; onSend: (details: Record<string, unknown>) => void }) {
  const [from, setFrom] = useState(m.left_from ?? "");
  const [left, setLeft] = useState(localNow);
  const [miles, setMiles] = useState(m.miles === null ? "" : String(m.miles));
  const [typed, setTyped] = useState("");
  const guess = left && miles.trim() && Number(miles) >= 0 ? guessArrival(new Date(left).toISOString(), Number(miles)) : null;
  const wrong = miles.trim() !== "" && !(Number(miles) >= 0);
  return (
    <form className="wl-form" data-testid="wl-leaving" onSubmit={(event) => { event.preventDefault(); if (!wrong) onSend({ status: "on_the_way", left_from: from, left_at: left ? new Date(left).toISOString() : null, miles: miles.trim() || null, arrives_at: typed ? new Date(typed).toISOString() : guess, arrives_guess: !typed && guess !== null }); }}>
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor={`from-${m.id}`}>Left from</label><input autoComplete="off" className="auth-input" id={`from-${m.id}`} maxLength={160} onChange={(event) => setFrom(event.target.value)} type="text" value={from} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`left-${m.id}`}>Left at</label><input className="auth-input" id={`left-${m.id}`} onChange={(event) => setLeft(event.target.value)} type="datetime-local" value={left} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`miles-${m.id}`}>Miles to the site</label><input autoComplete="off" className="auth-input" id={`miles-${m.id}`} inputMode="decimal" onChange={(event) => setMiles(event.target.value)} type="text" value={miles} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`arrives-${m.id}`}>Arrives at, if you know it</label><input className="auth-input" id={`arrives-${m.id}`} onChange={(event) => setTyped(event.target.value)} type="datetime-local" value={typed} /></div>
      </div>
      <p className="subtle" role="status">{wrong ? "The miles need to be a number." : typed ? "The others see the time you typed." : guess ? `That is ${arrivalWords({ arrives_at: guess, arrives_guess: true }, dayOf(new Date()))}. Worked out from the miles, no truck is followed.` : "With the miles we can work out an arrival. You can also leave it empty."}</p>
      <div className="client-control-row"><button className="wide-btn" disabled={busy || wrong} type="submit"><Truck size={18} /> {busy ? "Saving..." : "It is on the way"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Not yet</button></div>
    </form>
  );
}
