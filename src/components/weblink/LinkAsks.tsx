import { useId, useState } from "react";
import { Check, ChevronRight, FileDiff, MessageCircleQuestion } from "lucide-react";
import { formatDateTimeShort } from "../../lib/format";
import { dayOf, jobHref, type LinkAsk, type LinkJob, type LinkKind, type LinkTab } from "../../lib/webLink";
import { aboutChoices, agreedChanges, askDetails, askGroups, askName, askStart, askTone, askable, between, costWords, mayShare, shiftWords, waitingForUs, type AskForm, type Way } from "../../lib/webLinkAsks";
import type { LinkApi } from "../../lib/webLinkApi";
import { GoLink, ToneChip } from "./linkParts";

const tabOf: Record<LinkKind, LinkTab> = { material: "materials", work: "companies", deadline: "schedule" };

/** At the top of the job: what waits for an answer from this company. */
export function AsksWaiting({ job, now }: { job: LinkJob; now: Date }) {
  const list = waitingForUs(job), today = dayOf(now);
  if (!list.length) return null;
  const href = jobHref(job.job.id, "questions");
  return (
    <section aria-labelledby="wl-waiting" className="panel panel-wide" data-testid="wl-waiting">
      <h2 id="wl-waiting">Waiting for your answer</h2>
      <ul className="wl-list">{list.slice(0, 4).map((a) => { const { tone, label } = askTone(a, today); return <li key={a.id}><GoLink className="wl-line-link" to={`${href}#${a.id}`}><span><strong>{a.title}</strong><small>{askName(a)} from {a.from ?? "a company that is gone"} · {label}</small></span>{tone === "late" || tone === "risk" ? <ToneChip tone={tone} /> : null}<ChevronRight aria-hidden="true" size={18} /></GoLink></li>; })}</ul>
      {list.length > 4 ? <p className="subtle">And {list.length - 4} more under <GoLink to={href}>Questions</GoLink>.</p> : null}
    </section>
  );
}

/** Questions, and changes to what was agreed. A change counts once the other company said yes; nobody can change it afterwards. */
export function LinkAsks({ api, job, now, open, onChanged, onStale }: { api: LinkApi; job: LinkJob; now: Date; open: string; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const about = open.startsWith("about-") ? open.slice(6) : "";
  const [asking, setAsking] = useState<"" | LinkAsk["kind"]>(about ? "question" : "");
  const [count, setCount] = useState(30);
  const [refused, setRefused] = useState(""); // shown up here, because the card it is about may move to another group with the news
  const { ours, theirs, done } = askGroups(job), agreed = agreedChanges(job), today = dayOf(now);
  const others = askable(job);
  // The address says which line to ask about. Once that is done or closed it goes, so a reload does not open the form again.
  const close = () => { setAsking(""); if (about) window.history.replaceState(null, "", window.location.pathname); };
  const card = (a: LinkAsk) => <Ask a={a} api={api} job={job} key={a.id} onChanged={async (said) => { setRefused(""); await onChanged(said); }} onRefused={async (message) => { setRefused(message); await onStale(); }} today={today} />;
  return (
    <>
      <div className="panel wl-head"><h2>Questions and changes</h2>
        {others.length && !asking ? <div className="client-control-row"><button className="wide-btn" onClick={() => setAsking("question")} type="button"><MessageCircleQuestion aria-hidden="true" size={18} /> Ask a question</button>
          {job.seat.lead ? <button className="icon-btn" onClick={() => setAsking("change")} type="button"><FileDiff aria-hidden="true" size={16} /> Propose a change</button> : null}</div> : null}
      </div>
      {refused ? <div className="auth-error" role="alert">{refused}</div> : null}
      {asking ? <section className="panel panel-wide"><h3>{asking === "question" ? "A question" : "A change to what was agreed"}</h3><AskNew about={about} api={api} job={job} key={asking} kind={asking} onClose={close} onSent={async (said) => { close(); setRefused(""); await onChanged(said); }} today={today} /></section> : null}
      {agreed.length ? <section aria-labelledby="wl-agreed" className="panel panel-wide" data-testid="wl-agreed"><h3 id="wl-agreed">Changes both sides agreed to</h3>
        <ul className="wl-list">{agreed.map((sum) => <li className="wl-agreed" key={sum.company}><strong>{sum.company}</strong><span>{sum.count} change{sum.count === 1 ? "" : "s"}: {costWords(sum.cost).toLowerCase()} in money, {shiftWords(sum.days).toLowerCase()} in time.{sum.unknownCost ? ` ${sum.unknownCost} without a known cost.` : ""}{sum.unknownDays ? ` ${sum.unknownDays} without known days.` : ""}</span></li>)}</ul></section> : null}
      {ours.length ? <><h3 className="wl-group">Waiting for you</h3><ul className="wl-cards" data-testid="wl-asks-ours">{ours.map(card)}</ul></> : null}
      {theirs.length ? <><h3 className="wl-group">Waiting for others</h3><ul className="wl-cards" data-testid="wl-asks-theirs">{theirs.map(card)}</ul></> : null}
      {done.length ? <><h3 className="wl-group">Done</h3><ul className="wl-cards" data-testid="wl-asks-done">{done.slice(0, Math.max(count, done.findIndex((a) => a.id === open) + 1)).map(card)}</ul></> : null}
      {done.length > count ? <button className="icon-btn" onClick={() => setCount(count + 30)} type="button">Show {Math.min(30, done.length - count)} more</button> : null}
      {!job.asks.length && !asking ? <div className="empty-state" data-testid="wl-no-asks">{others.length ? "No questions yet. What you ask here is between the two companies, with the day and the answer kept." : "Nobody to ask yet. Once another company has joined, you can ask it something here."}</div> : null}
    </>
  );
}

const ways = { cost: [["", "Not known yet"], ["more", "It costs more"], ["less", "It costs less"], ["none", "No change"]], days: [["", "Not known yet"], ["more", "It takes longer"], ["less", "It saves time"], ["none", "No change"]] } as const;

function AskNew({ about, api, job, kind, onClose, onSent, today }: { about: string; api: LinkApi; job: LinkJob; kind: LinkAsk["kind"]; onClose: () => void; onSent: (said: string) => Promise<void>; today: string }) {
  const id = useId();
  const others = askable(job), lines = aboutChoices(job);
  const [form, setForm] = useState<AskForm>(() => askStart(others.length === 1 ? others[0].id : "", lines.some((line) => line.value === about) ? about : ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (more: Partial<AskForm>) => setForm((before) => ({ ...before, ...more }));
  const to = others.find((company) => company.id === form.to);
  const share = kind === "question" && mayShare(job, form.to);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ready = askDetails(kind, { ...form, shared: share && form.shared }, today);
    if ("problem" in ready) { setError(ready.problem); return; }
    setBusy(true); setError("");
    const sent = await api.askCompany(job.job.id, kind, form.to, ready.details);
    if (sent.ok) { await onSent(`Sent to ${to?.name ?? "them"}.`); return; }
    setError(sent.message); setBusy(false);
  }
  const way = (key: "cost" | "days", label: string, unit: string) => {
    const picked = key === "cost" ? form.costWay : form.daysWay;
    return <>
      <div className="wl-field"><label className="auth-label" htmlFor={`${id}-${key}-way`}>{label}</label><select className="auth-input" id={`${id}-${key}-way`} onChange={(event) => set(key === "cost" ? { costWay: event.target.value as Way } : { daysWay: event.target.value as Way })} value={picked}>{ways[key].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></div>
      {picked === "more" || picked === "less" ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-${key}`}>{unit}</label><input autoComplete="off" className="auth-input" id={`${id}-${key}`} inputMode={key === "cost" ? "decimal" : "numeric"} maxLength={16} onChange={(event) => set({ [key]: event.target.value })} type="text" value={form[key]} /></div> : null}
    </>;
  };
  return (
    <form className="wl-form" data-testid="wl-ask-form" noValidate onSubmit={(event) => void send(event)}>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-to`}>{kind === "question" ? "Who do you ask" : "Who has to say yes"}</label><select className="auth-input" id={`${id}-to`} onChange={(event) => set({ to: event.target.value })} value={form.to}><option value="">Pick a company</option>{others.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-by`}>Answer by</label><input className="auth-input" id={`${id}-by`} min={today} onChange={(event) => set({ answer_by: event.target.value })} type="date" value={form.answer_by} /></div>
        <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-title`}>{kind === "question" ? "Your question, in a few words" : "What changes, in a few words"}</label><input autoComplete="off" className="auth-input" id={`${id}-title`} maxLength={160} onChange={(event) => set({ title: event.target.value })} type="text" value={form.title} /></div>
        <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-words`}>More about it</label><textarea className="auth-input" id={`${id}-words`} maxLength={2000} onChange={(event) => set({ words: event.target.value })} rows={3} value={form.words} /></div>
        {kind === "change" ? <>{way("cost", "The money", "How much, in dollars")}{way("days", "The time", "How many days")}</> : null}
        {lines.length ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-about`}>Is it about one of these?</label><select className="auth-input" id={`${id}-about`} onChange={(event) => set({ about: event.target.value })} value={form.about}><option value="">Nothing in particular</option>{lines.map((line) => <option key={line.value} value={line.value}>{line.label}</option>)}</select></div> : null}
      </div>
      {share ? <label className="wl-tick"><input checked={form.shared} onChange={(event) => set({ shared: event.target.checked })} type="checkbox" /><span>All partners on this job may read the question and the answer</span></label> : null}
      <p className="subtle">{kind === "change" ? `Only ${to?.name ?? "the company you pick"} and your company see this. It counts once their lead says yes. After that nobody can change it, only a new change can.` : share && form.shared ? "The company running the job and all partners read it. Suppliers and those who only look don't." : `Only ${to?.name ?? "the company you pick"} and your company read this.`}</p>
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : kind === "question" ? "Send the question" : "Send the change"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button></div>
    </form>
  );
}

function Ask({ a, api, job, onChanged, onRefused, today }: { a: LinkAsk; api: LinkApi; job: LinkJob; onChanged: (said: string) => Promise<void>; onRefused: (message: string) => Promise<void>; today: string }) {
  const id = useId();
  const [mode, setMode] = useState<"" | "answered" | "yes" | "no" | "back">("");
  const [words, setWords] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { tone, label } = askTone(a, today), open = a.status === "open", change = a.kind === "change";
  const mayAnswer = open && a.for_us && (!change || job.seat.lead), mayTakeBack = open && a.mine && (!change || job.seat.lead);
  async function send(says: "answered" | "yes" | "no" | "back") {
    if (says === "answered" && !words.trim()) { setError("Type your answer."); return; }
    setBusy(true); setError("");
    const saved = await api.answerAsk(job.job.id, a.id, says, says === "back" ? "" : words.trim());
    setBusy(false);
    if (saved.ok) { setMode(""); setWords(""); await onChanged(says === "back" ? "Taken back." : says === "yes" ? "Agreed. Both sides see it now." : says === "no" ? "They see that you said no." : "Answered."); }
    else if (saved.hint) await onRefused(saved.message); else setError(saved.message);
  }
  return (
    <li className={`panel wl-card is-${tone}`} data-testid="wl-ask" id={a.id}>
      <div className="wl-card-top"><div><h3>{a.title}</h3><p className="subtle">{askName(a)} · {between(a)}{a.shared ? " · all partners read it" : ""}</p></div>{tone === "fine" ? <span className="wl-chip">{label}</span> : <ToneChip tone={tone}>{label}</ToneChip>}</div>
      {a.words ? <p className="wl-owner-words">{a.words}</p> : null}
      {change || a.about ? <dl className="wl-facts">{change ? <><div><dt>Money</dt><dd>{costWords(a.cost)}</dd></div><div><dt>Time</dt><dd>{shiftWords(a.days)}</dd></div></> : null}{a.about ? <div><dt>About</dt><dd>{(job.seat.side === "viewer" && a.about.kind !== "deadline") || (job.seat.side === "supplier" && a.about.kind !== "material") ? a.about.name : <GoLink to={`${jobHref(job.job.id, tabOf[a.about.kind])}#${a.about.id}`}>{a.about.name}</GoLink>}</dd></div> : null}</dl> : null}
      <p className="wl-signed"><small>{change ? "Proposed" : "Asked"} by {a.asked_name}, {formatDateTimeShort(a.asked_at)}</small></p>
      {a.answered_at && a.status !== "back" ? <p className="wl-answer"><strong>{a.status === "yes" ? "Yes" : a.status === "no" ? "No" : "Answer"}</strong>{a.answer ? `: ${a.answer}` : ""} <small>{a.answered_name}, {formatDateTimeShort(a.answered_at)}</small></p> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mode && mode !== "back" ? (
        <form className="wl-form" data-testid="wl-answer-form" noValidate onSubmit={(event) => { event.preventDefault(); void send(mode); }}>
          {mode === "yes" ? <p>With your yes this counts for both companies: {costWords(a.cost).toLowerCase()} in money, {shiftWords(a.days).toLowerCase()} in time. It can't be taken back.</p> : null}
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-answer`}>{mode === "answered" ? "Your answer" : mode === "no" ? "Why not, if you want to say" : "A word with it, if you want"}</label><textarea className="auth-input" id={`${id}-answer`} maxLength={2000} onChange={(event) => setWords(event.target.value)} rows={3} value={words} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : mode === "yes" ? <><Check aria-hidden="true" size={18} /> Yes, we agree</> : mode === "no" ? "Send our no" : "Send the answer"}</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Close</button></div>
        </form>
      ) : mode === "back" ? <div aria-label="Take it back?" className="client-control-row" role="group"><span>It stays in the list as taken back.</span><button className="icon-btn" disabled={busy} onClick={() => void send("back")} type="button">Yes, take it back</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Keep</button></div>
        : mayAnswer || mayTakeBack ? <div className="client-control-row">
          {mayAnswer ? change ? <><button aria-label={`Yes: ${a.title}`} className="icon-btn" onClick={() => setMode("yes")} type="button">Yes</button><button aria-label={`No: ${a.title}`} className="icon-btn" onClick={() => setMode("no")} type="button">No</button></> : <button aria-label={`Answer: ${a.title}`} className="icon-btn" onClick={() => setMode("answered")} type="button">Answer</button> : null}
          {mayTakeBack ? <button aria-label={`Take back: ${a.title}`} className="icon-btn" onClick={() => setMode("back")} type="button">Take back</button> : null}
        </div> : open && a.for_us ? <p className="subtle">A lead of your company can say yes or no.</p> : null}
    </li>
  );
}
