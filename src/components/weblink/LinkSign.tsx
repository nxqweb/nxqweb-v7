import { useId, useState } from "react";
import { Check, PackageCheck } from "lucide-react";
import { formatDateTimeShort } from "../../lib/format";
import { isDone, dayOf, hasProblem, problemWords, type LinkDelivery, type LinkJob, type LinkMaterial } from "../../lib/webLink";
import { cameWords, deliverySteps, signDetails, signStart, type SignForm } from "../../lib/webLinkAsks";
import type { LinkApi } from "../../lib/webLinkApi";
import { ToneChip } from "./linkParts";

// Signing for a delivery, and the talk when something was wrong with it.
const localNow = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const wrongs = [{ key: "short", label: "Something is missing" }, { key: "damaged", label: "Something is broken" }, { key: "wrong", label: "Not what was ordered" }] as const;

export function SignFor({ api, job, m, onClose, onDone, onStale }: { api: LinkApi; job: LinkJob; m: LinkMaterial; onClose: () => void; onDone: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const id = useId();
  const [form, setForm] = useState<SignForm>(() => signStart(m, localNow()));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (more: Partial<SignForm>) => setForm((before) => ({ ...before, ...more }));
  const bad = form.short || form.damaged || form.wrong;
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ready = signDetails(form, new Date());
    if ("problem" in ready) { setError(ready.problem); return; }
    setBusy(true); setError("");
    const signed = await api.sign(job.job.id, m.id, { ...ready.details, version: m.version });
    if (signed.ok) { await onDone(form.more_comes ? `Signed. The rest of ${m.name} is still to come.` : `Signed for ${m.name}.`); return; }
    if (signed.hint === "link_changed") { await onStale(); setError("Somebody changed this a moment ago. Their news is in now, and what you typed is still here. Look at it and sign again."); } else setError(signed.message);
    setBusy(false);
  }
  const box = (key: "short" | "damaged" | "wrong" | "more_comes", label: string) => <label className="wl-tick" key={key}><input checked={form[key]} onChange={(event) => set({ [key]: event.target.checked })} type="checkbox" /><span>{label}</span></label>;
  return (
    <form className="wl-form wl-late-form" data-testid="wl-sign" noValidate onSubmit={(event) => void send(event)}>
      <h4>Sign for {m.name}</h4>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-got`}>How much came</label><input autoComplete="off" className="auth-input" id={`${id}-got`} maxLength={80} onChange={(event) => set({ got: event.target.value })} type="text" value={form.got} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-at`}>When it came</label><input className="auth-input" id={`${id}-at`} onChange={(event) => set({ came_at: event.target.value })} type="datetime-local" value={form.came_at} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-spot`}>Where it is now</label><input autoComplete="off" className="auth-input" id={`${id}-spot`} maxLength={160} onChange={(event) => set({ spot: event.target.value })} type="text" value={form.spot} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-ticket`}>Number on the delivery ticket</label><input autoComplete="off" className="auth-input" id={`${id}-ticket`} maxLength={60} onChange={(event) => set({ ticket: event.target.value })} type="text" value={form.ticket} /></div>
      </div>
      <fieldset className="wl-ticks"><legend>Is anything wrong with it?</legend>{wrongs.map((item) => box(item.key, item.label))}</fieldset>
      {bad ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-words`}>What is wrong</label><textarea aria-describedby={`${id}-words-hint`} className="auth-input" id={`${id}-words`} maxLength={1000} onChange={(event) => set({ words: event.target.value })} rows={2} value={form.words} /><small className="subtle" id={`${id}-words-hint`}>Read by your company, the company running the job and the one that brought it. Nobody else.</small></div> : null}
      <fieldset className="wl-ticks"><legend>Was that all of it?</legend>{box("more_comes", "No, more is still to come")}</fieldset>
      {form.more_comes ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-rest`}>The rest comes on, if you know it</label><input className="auth-input" id={`${id}-rest`} onChange={(event) => set({ rest_on: event.target.value })} type="date" value={form.rest_on} /></div> : null}
      <p className="subtle">Your name and the time stay with it. It can't be changed later, only taken back as long as nobody has answered.</p>
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit"><PackageCheck aria-hidden="true" size={18} /> {busy ? "Signing..." : "Sign for it"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Not yet</button></div>
    </form>
  );
}

/** Everything that came of one material, newest first. */
export function Came({ api, job, m, now, takes, onDone, onRefused }: { api: LinkApi; job: LinkJob; m: LinkMaterial; now: Date; takes: boolean; onDone: (said: string) => Promise<void>; onRefused: (message: string) => Promise<void> }) {
  if (!m.came?.length) return null;
  return <ul aria-label={`What came of ${m.name}`} className="wl-came" data-testid="wl-came">{m.came.map((d, n) => <Delivery api={api} d={d} job={job} key={d.id} m={m} newest={n === 0} now={now} onDone={onDone} onRefused={onRefused} takes={takes} />)}</ul>;
}

function Delivery({ api, d, job, m, newest, now, takes, onDone, onRefused }: { api: LinkApi; d: LinkDelivery; job: LinkJob; m: LinkMaterial; newest: boolean; now: Date; takes: boolean; onDone: (said: string) => Promise<void>; onRefused: (message: string) => Promise<void> }) {
  const id = useId();
  const [mode, setMode] = useState<"" | "agree" | "differ" | "unsign">("");
  const [words, setWords] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const steps = deliverySteps(d, newest && !isDone(job), takes, m.bring);
  const bad = hasProblem(d);
  async function run(work: ReturnType<LinkApi["unsign"]>, said: string) {
    setBusy(true); setError("");
    const answer = await work;
    setBusy(false);
    if (answer.ok) { setMode(""); setWords(""); await onDone(said); } else if (answer.hint) await onRefused(answer.message); else setError(answer.message);
  }
  return (
    <li className={bad && !d.settled_at ? "is-open" : undefined}>
      <p><strong>{cameWords(d, dayOf(now))}</strong>{d.signed_name ? <small>Signed by {d.signed_name}{d.company ? `, ${d.company}` : ""}{d.ticket ? ` · Ticket ${d.ticket}` : ""}</small> : null}</p>
      {bad ? <p className="wl-why"><ToneChip tone={d.settled_at ? "done" : "risk"}>{d.settled_at ? "Settled" : problemWords(d)}</ToneChip> {d.settled_at ? `${problemWords(d)}. ` : ""}{d.words}</p> : null}
      {d.answered_at ? <p className="wl-answer"><strong>{d.answer_agrees ? `${m.bring ? "You take" : "They take"} care of it` : `${m.bring ? "You" : "They"} see it differently`}</strong>{d.answer ? `: ${d.answer}` : ""} <small>{d.answered_name}, {formatDateTimeShort(d.answered_at)}</small></p> : null}
      {d.settled_at ? <small>Settled by {d.settled_name}, {formatDateTimeShort(d.settled_at)}</small> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mode === "agree" || mode === "differ" ? (
        <form className="wl-form" onSubmit={(event) => { event.preventDefault(); if (mode === "differ" && !words.trim()) { setError("Say how you see it."); return; } void run(api.answerDelivery(job.job.id, d.id, mode === "agree", words.trim()), "They can read your answer now."); }}>
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-answer`}>{mode === "agree" ? "What you do about it, and when" : "How you see it"}</label><textarea className="auth-input" id={`${id}-answer`} maxLength={1000} onChange={(event) => setWords(event.target.value)} rows={2} value={words} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : "Send"}</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Close</button></div>
        </form>
      ) : mode === "unsign" ? <div aria-label="Take it back?" className="client-control-row" role="group"><span>The line goes back to how it was before.</span><button className="icon-btn" disabled={busy} onClick={() => void run(api.unsign(job.job.id, d.id), "Taken back. It is as if nobody had signed.")} type="button">Yes, take it back</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Keep</button></div>
        : steps.settle || steps.answer || steps.unsign ? <div className="client-control-row">
          {steps.answer ? <><button className="icon-btn" disabled={busy} onClick={() => setMode("agree")} type="button">We take care of it</button><button className="icon-btn" disabled={busy} onClick={() => setMode("differ")} type="button">We see it differently</button></> : null}
          {steps.settle ? <button aria-label={`It is settled: ${m.name}`} className="icon-btn" disabled={busy} onClick={() => void run(api.settleDelivery(job.job.id, d.id), "Settled.")} type="button"><Check aria-hidden="true" size={16} /> It is settled</button> : null}
          {steps.unsign ? <button aria-label={`Take back the signature for ${m.name}`} className="icon-btn" disabled={busy} onClick={() => setMode("unsign")} type="button">Take back</button> : null}
        </div> : null}
    </li>
  );
}
