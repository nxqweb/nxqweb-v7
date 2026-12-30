import { useId, useState } from "react";
import { Check, Clock, Megaphone } from "lucide-react";
import { formatDateTimeShort } from "../../lib/format";
import { heldWords, ifLate, isFinished, jobHref, lateDetails, lateNews, lateStart, lateWords, neededLater, onRoad, rightAt, unreadLate, type Held, type LateChain, type LateForm, type LinkDeadline, type LinkJob, type LinkKind, type LinkLate, type LinkMaterial, type LinkTab, type LinkWork } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { GoLink } from "./linkParts";

// Everything around "running late": saying it, reading it, and what it holds up.
type AnyLine = LinkMaterial | LinkWork | LinkDeadline;
const tabOf: Record<LinkKind, LinkTab> = { material: "materials", work: "companies", deadline: "schedule" };

/** What waits for a late line, step by step. */
export function HoldsUp({ held, title = "This holds up", most = 5 }: { held: Held[]; title?: string; most?: number }) {
  if (!held.length) return null;
  return <div className="wl-holds" data-testid="wl-holds"><strong>{title}</strong><ul>{held.slice(0, most).map((h) => <li key={h.id}>{heldWords(h)}</li>)}{held.length > most ? <li>and {held.length - most} more</li> : null}</ul></div>;
}

const quick = {
  road: [{ label: "30 minutes", minutes: 30 }, { label: "1 hour", minutes: 60 }, { label: "2 hours", minutes: 120 }, { label: "1 day", days: 1 }],
  days: [{ label: "1 day", days: 1 }, { label: "2 days", days: 2 }, { label: "3 days", days: 3 }, { label: "1 week", days: 7 }],
};
const names: Record<keyof LateForm, string> = { arrives_at: "New arrival", promised_for: "New day", starts_on: "New first day", ends_on: "New last day", due_on: "New day" };

/** The button "Running late" at a line, and its form: how much later, why, and what that does to the others, before anybody is told. */
export function RunningLate({ api, job, kind, line, now, onDone, onStale }: { api: LinkApi; job: LinkJob; kind: LinkKind; line: AnyLine; now: Date; onDone: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  const [form, setForm] = useState<LateForm>({});
  const [why, setWhy] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (job.seat.side === "viewer" || rightAt(job, line) === "none" || isFinished(kind, line)) return null;
  if (!open) return <button aria-label={`Running late: ${line.name}`} className="icon-btn" onClick={() => setOpen(true)} type="button"><Clock aria-hidden="true" size={16} /> Running late</button>;
  const checked = picked ? lateDetails(line, form, now) : null;
  const held = checked && "details" in checked ? ifLate(job, kind, line, checked.details, now) : [];
  const later = kind === "work" && checked && "details" in checked ? neededLater(job, line as LinkWork, checked.details) : [];
  const pick = (label: string, later: { days?: number; minutes?: number } | null) => { setPicked(label); setError(""); setForm(later ? lateStart(kind, line, new Date(), later) : {}); };
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checked) { setError("Pick how much later, or that you don't know yet."); return; }
    if ("problem" in checked) { setError(checked.problem); return; }
    setBusy(true); setError("");
    const said = await api.sayLate(kind, job.job.id, line.id, { ...checked.details, version: line.version }, why.trim());
    if (said.ok) { setBusy(false); setOpen(false); setPicked(""); setForm({}); setWhy(""); await onDone(`Told: ${line.name} is running late.`); return; }
    if (said.hint === "link_changed") { await onStale(); setError("Somebody changed this a moment ago. Their news is in now, and what you typed is still here. Look at it and send again."); } else setError(said.message);
    setBusy(false);
  }
  return (
    <form className="wl-form wl-late-form" data-testid="wl-late-form" noValidate onSubmit={(event) => void send(event)}>
      <h4>{line.name} is running late</h4>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div aria-label="How much later" className="wl-filters" role="group">
        {(onRoad(kind, line) ? quick.road : quick.days).map((choice) => <button aria-pressed={picked === choice.label} className="icon-btn" key={choice.label} onClick={() => pick(choice.label, choice)} type="button">{choice.label}</button>)}
        <button aria-pressed={picked === "other"} className="icon-btn" onClick={() => pick("other", { days: 1 })} type="button">Another day</button>
        <button aria-pressed={picked === "open"} className="icon-btn" onClick={() => pick("open", null)} type="button">I don't know yet</button>
      </div>
      {picked && picked !== "open" ? <div className="wl-fields">{(Object.keys(form) as (keyof LateForm)[]).map((key) => (
        <div className="wl-field" key={key}><label className="auth-label" htmlFor={`${id}-${key}`}>{names[key]}</label><input className="auth-input" id={`${id}-${key}`} onChange={(event) => { setPicked("other"); setForm({ ...form, [key]: event.target.value }); }} type={key === "arrives_at" ? "datetime-local" : "date"} value={form[key] ?? ""} /></div>))}</div> : null}
      <div className="wl-field"><label className="auth-label" htmlFor={`${id}-why`}>Why, in a few words</label><input aria-describedby={`${id}-why-hint`} autoComplete="off" className="auth-input" id={`${id}-why`} maxLength={300} onChange={(event) => setWhy(event.target.value)} type="text" value={why} /><small className="subtle" id={`${id}-why-hint`}>Everybody who can see this line reads it. You can leave it empty.</small></div>
      {checked && "details" in checked ? held.length ? <HoldsUp held={held} title="This would hold up" /> : <p className="subtle">{job.seat.side === "supplier" ? "The company you bring it to sees what it holds up." : "It moves nothing else that you can see on this job."}</p> : null}
      {later.length ? <p className="subtle" data-testid="wl-needed-later">{later.length > 3 ? `${later.slice(0, 3).join(", ")} and ${later.length - 3} more are` : `${later.join(" and ")} ${later.length === 1 ? "is" : "are"}`} then needed that much later too.</p> : null}
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit"><Megaphone aria-hidden="true" size={18} /> {busy ? "Telling them..." : "Tell everybody"}</button><button className="icon-btn" disabled={busy} onClick={() => { setOpen(false); setError(""); }} type="button">Not now</button></div>
    </form>
  );
}

const readers = (news: LinkLate, us: string) => (news.got ? [us, ...news.got_by.filter((name) => name !== us)] : news.got_by);
/** The message at its line: what was said, why, and who has confirmed it. */
export function LateNote({ job, id, now }: { job: LinkJob; id: string; now: Date }) {
  const news = lateNews(job, id), words = news ? lateWords(job, news, now) : null;
  if (!news || !words) return null;
  const known = readers(news, job.companies.find((company) => company.mine)?.name ?? "Your company");
  return (
    <div className="wl-late-note" data-testid="wl-late-note">
      <p><strong>{words.title}.</strong> {words.when}</p>
      {news.why ? <p>Why: {news.why}</p> : null}
      <small>{[formatDateTimeShort(news.said_at), job.seat.side === "viewer" ? "" : known.length ? `Confirmed by ${known.join(", ")}` : "Nobody has confirmed it yet"].filter(Boolean).join(" · ")}</small>
    </div>
  );
}

/** The late messages for this company, at the top until it says "Got it". */
export function LateNews({ api, chain, job, now, onChanged, onStale }: { api: LinkApi; chain: LateChain; job: LinkJob; now: Date; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const list = unreadLate(job);
  if (!list.length && !error) return null;
  async function got(news: LinkLate) {
    setBusy(news.item_id); setError("");
    const saved = await api.gotIt(job.job.id, news.item_id, news.said_at);
    if (saved.ok) await onChanged("The others see that you know."); else { setError(saved.message); if (saved.hint) await onStale(); }
    setBusy("");
  }
  return (
    <section aria-labelledby="wl-late-title" className="panel panel-wide wl-late" data-testid="wl-late">
      <h2 id="wl-late-title"><Clock aria-hidden="true" size={20} /> Running late</h2>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <ul className="wl-list">{(all ? list : list.slice(0, 5)).map((news) => {
        const words = lateWords(job, news, now);
        if (!words) return null;
        const ours = chain.held(news.kind, news.item_id).filter((h) => h.mine);
        const looksOnly = job.seat.side === "viewer";
        return (
          <li className="wl-late-item" key={news.item_id}>
            <div><p><strong>{words.title}</strong></p><p>{words.when}{news.why ? ` ${/[.!?]$/.test(news.why) ? news.why : `${news.why}.`}` : ""}</p>
              {looksOnly || job.seat.side === "supplier" ? null : ours.length ? <HoldsUp held={ours} title="For your company" /> : <p className="subtle">Your own days don't move because of it.</p>}
              <small>{formatDateTimeShort(news.said_at)}</small></div>
            <div className="client-control-row">{looksOnly ? null : <button aria-label={`Got it: ${words.title}`} className="wide-btn" disabled={Boolean(busy)} onClick={() => void got(news)} type="button"><Check aria-hidden="true" size={18} /> {busy === news.item_id ? "Saving..." : "Got it"}</button>}
              <GoLink className="icon-btn" label={`Look at it: ${words.title}`} to={`${jobHref(job.job.id, tabOf[news.kind])}#${news.item_id}`}>Look at it</GoLink></div>
          </li>
        );
      })}</ul>
      {list.length > 5 && !all ? <button className="icon-btn" onClick={() => setAll(true)} type="button">Show {list.length - 5} more</button> : null}
    </section>
  );
}
