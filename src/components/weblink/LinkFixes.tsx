import { useId, useRef, useState } from "react";
import { Check, ChevronRight, ListPlus, Search } from "lucide-react";
import { formatDateTimeShort } from "../../lib/format";
import { dayOf, jobHref, type LinkFix, type LinkJob, type LinkKind, type LinkTab } from "../../lib/webLink";
import { aboutChoices } from "../../lib/webLinkAsks";
import { fixCount, fixDetails, fixFits, fixGroups, fixNext, fixStart, fixSteps, fixTone, fixWho, fixers, fixesForUs, isOwn, mayHandOn, sayWords, talkWords, type FixForm, type FixSay } from "../../lib/webLinkFixes";
import type { LinkApi } from "../../lib/webLinkApi";
import { GoLink, ToneChip } from "./linkParts";

const tabOf: Record<LinkKind, LinkTab> = { material: "materials", work: "companies", deadline: "schedule" };

/** At the top of the job: what this company has to put right, or to look at. */
export function FixesWaiting({ job, now }: { job: LinkJob; now: Date }) {
  const list = fixesForUs(job), today = dayOf(now), href = jobHref(job.job.id, "fixes");
  if (!list.length) return null;
  return (
    <section aria-labelledby="wl-fix-waiting" className="panel panel-wide" data-testid="wl-fix-waiting">
      <h2 id="wl-fix-waiting">On the fix list for you</h2>
      <ul className="wl-list">{list.slice(0, 4).map((f) => { const { tone, label } = fixTone(f, today); return <li key={f.id}><GoLink className="wl-line-link" to={`${href}#${f.id}`}><span><strong>{f.title}</strong><small>{[f.place, fixWho(f), label].filter(Boolean).join(" · ")}</small></span>{tone === "late" || tone === "risk" ? <ToneChip tone={tone} /> : null}<ChevronRight aria-hidden="true" size={18} /></GoLink></li>; })}</ul>
      {list.length > 4 ? <p className="subtle">And {list.length - 4} more on the <GoLink to={href}>fix list</GoLink>.</p> : null}
    </section>
  );
}

/** What has to be put right. The company that found it says who fixes it and by when, and only that company says that it is good. */
export function LinkFixes({ api, job, now, open, onChanged, onStale }: { api: LinkApi; job: LinkJob; now: Date; open: string; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const [adding, setAdding] = useState<"" | "new" | LinkFix>("");
  const [find, setFind] = useState("");
  const [count, setCount] = useState(30);
  const [refused, setRefused] = useState(""); // up here, because the card it is about may move to another group with the news
  const today = dayOf(now), others = fixers(job), shown = job.fixes.filter((f) => fixFits(f, find));
  const { toFix, toCheck, waiting, over } = fixGroups(shown), sum = fixCount(job.fixes);
  const card = (f: LinkFix) => <Fix api={api} f={f} job={job} key={f.id} onChanged={async (said) => { setRefused(""); await onChanged(said); }} onHandOn={() => { setAdding(f); window.scrollTo(0, 0); }} onRefused={async (message) => { setRefused(message); await onStale(); }} today={today} />;
  const group = (title: string, list: LinkFix[], testid: string) => (list.length ? <><h3 className="wl-group">{title} <span className="subtle">{list.length}</span></h3><ul className="wl-cards" data-testid={testid}>{list.map(card)}</ul></> : null);
  return (
    <>
      <div className="panel wl-head"><div><h2>Fix list</h2>{sum.all ? <p className="subtle" data-testid="wl-fix-sum">{sum.good} of {sum.all} done{job.seat.side === "runner" ? " on the whole job" : ""}</p> : null}</div>
        {others.length && !adding ? <button className="wide-btn" onClick={() => setAdding("new")} type="button"><ListPlus aria-hidden="true" size={18} /> Add something to fix</button> : null}
        {sum.all ? <div aria-hidden="true" className="wl-bar-line"><span style={{ width: `${Math.round((sum.good / sum.all) * 100)}%` }} /></div> : null}
        {job.fixes.length > 8 ? <label className="wl-find"><Search aria-hidden="true" size={18} /><span className="sr-only">Find something on the list</span><input className="auth-input" onChange={(event) => setFind(event.target.value)} placeholder="Find by words, place or company" type="search" value={find} /></label> : null}
      </div>
      {refused ? <div className="auth-error" role="alert">{refused}</div> : null}
      {adding ? <section className="panel panel-wide"><h3>{adding === "new" ? "Something to fix" : `Hand on: ${adding.title}`}</h3><FixNew api={api} from={adding === "new" ? undefined : adding} job={job} key={adding === "new" ? "new" : adding.id} onClose={() => setAdding("")} onSent={async (said) => { if (adding !== "new") setAdding(""); setRefused(""); await onChanged(said); }} today={today} /></section> : null}
      {group("For you to fix", toFix, "wl-fix-ours")}
      {group("For you to check", toCheck, "wl-fix-check")}
      {group("With others", waiting, "wl-fix-theirs")}
      {over.length ? <><h3 className="wl-group">Done <span className="subtle">{over.length}</span></h3><ul className="wl-cards" data-testid="wl-fix-done">{over.slice(0, Math.max(count, over.findIndex((f) => f.id === open) + 1)).map(card)}</ul></> : null}
      {over.length > count ? <button className="icon-btn" onClick={() => setCount(count + 30)} type="button">Show {Math.min(30, over.length - count)} more</button> : null}
      {!job.fixes.length && !adding ? <div className="empty-state" data-testid="wl-no-fixes">Nothing to fix. When something is not right, put it here with the place, who fixes it and by when. It stays until the one who found it says it is good.</div> : null}
      {job.fixes.length && !shown.length ? <div className="empty-state">Nothing on the list fits "{find}".</div> : null}
    </>
  );
}

function FixNew({ api, from, job, onClose, onSent, today }: { api: LinkApi; from?: LinkFix; job: LinkJob; onClose: () => void; onSent: (said: string) => Promise<void>; today: string }) {
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  const others = fixers(job).filter((company) => !from || (!company.own && company.name !== from.from)), lines = aboutChoices(job);
  const [form, setForm] = useState<FixForm>(() => fixStart(others.length === 1 ? others[0].id : "", from));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (more: Partial<FixForm>) => setForm((before) => ({ ...before, ...more }));
  const to = others.find((company) => company.id === form.to), own = to?.own === true;
  const runner = job.companies.find((company) => company.side === "runner")?.name ?? "the company running the job";
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ready = fixDetails(form, own, today, from);
    if ("problem" in ready) { setError(ready.problem); return; }
    setBusy(true); setError("");
    const sent = await api.fix(job.job.id, form.to, ready.details);
    setBusy(false);
    if (!sent.ok) { setError(sent.message); return; }
    setForm(fixNext(form)); first.current?.focus();
    await onSent(from ? `Handed on to ${to?.name}.` : `"${form.title.trim()}" is on the list${own ? "" : ` for ${to?.name}`}.`);
  }
  const readers = !to ? "The company you pick reads it, and so does the company running the job." : own ? (job.seat.side === "runner" || form.private ? "Only your company reads this." : `Your company and ${runner} read this.`) : job.seat.side === "runner" || to.name === runner ? `Only ${to.name} and your company read this.` : `${to.name}, your company and ${runner} read this. Nobody else.`;
  return (
    <form className="wl-form" data-testid="wl-fix-form" noValidate onSubmit={(event) => void send(event)}>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-title`}>What is wrong, in a few words</label><input autoComplete="off" className="auth-input" id={`${id}-title`} maxLength={160} onChange={(event) => set({ title: event.target.value })} ref={first} type="text" value={form.title} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-place`}>Where exactly</label><input autoComplete="off" className="auth-input" id={`${id}-place`} maxLength={160} onChange={(event) => set({ place: event.target.value })} placeholder="For example level 2, room 204" type="text" value={form.place} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-to`}>Who fixes it</label><select className="auth-input" id={`${id}-to`} onChange={(event) => set({ to: event.target.value })} value={form.to}><option value="">Pick a company</option>{others.map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}</select></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-due`}>Fixed by</label><input className="auth-input" id={`${id}-due`} min={today} onChange={(event) => set({ due_on: event.target.value })} type="date" value={form.due_on} /></div>
        {lines.length ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-about`}>Is it about one of these?</label><select className="auth-input" id={`${id}-about`} onChange={(event) => set({ about: event.target.value })} value={form.about}><option value="">Nothing in particular</option>{lines.map((line) => <option key={line.value} value={line.value}>{line.label}</option>)}</select></div> : null}
        <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-words`}>More about it</label><textarea className="auth-input" id={`${id}-words`} maxLength={2000} onChange={(event) => set({ words: event.target.value })} rows={2} value={form.words} /></div>
      </div>
      <div className="wl-ticks"><label className="wl-tick"><input checked={form.urgent} onChange={(event) => set({ urgent: event.target.checked })} type="checkbox" /><span>It is urgent</span></label>
        {own && job.seat.side === "partner" ? <label className="wl-tick"><input checked={form.private} onChange={(event) => set({ private: event.target.checked })} type="checkbox" /><span>Only our company may see it</span></label> : null}</div>
      <p className="subtle">{readers}{from ? ` ${from.from === runner ? `${runner} sees that you handed it on.` : `${from.from ?? "The company it came from"} is not told.`} When it is good, say so to them too.` : ""}</p>
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : from ? "Hand it on" : "Put it on the list"}</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button></div>
    </form>
  );
}

function Fix({ api, f, job, onChanged, onHandOn, onRefused, today }: { api: LinkApi; f: LinkFix; job: LinkJob; onChanged: (said: string) => Promise<void>; onHandOn: () => void; onRefused: (message: string) => Promise<void>; today: string }) {
  const id = useId();
  const [mode, setMode] = useState<"" | FixSay>("");
  const [words, setWords] = useState("");
  const [day, setDay] = useState(f.due_on ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { tone, label } = fixTone(f, today), steps = fixSteps(f), said = f.talk;
  const opens = !((job.seat.side === "viewer" && f.about?.kind !== "deadline") || (job.seat.side === "supplier" && f.about?.kind !== "material"));
  async function send(says: FixSay) {
    if (sayWords[says].must && !words.trim()) { setError("Say in a few words what you mean."); return; }
    if (says === "day" && day && day < today) { setError("This day is over already. Pick a later one."); return; }
    setBusy(true); setError("");
    const saved = await api.fixSay(job.job.id, f.id, f.version, says, words.trim(), says === "day" ? day || null : null);
    setBusy(false);
    if (saved.ok) { setMode(""); setWords(""); await onChanged(sayWords[says].said); } else if (saved.hint) await onRefused(saved.message); else setError(saved.message);
  }
  const press = (says: FixSay) => { setError(""); if (says === "day") setDay(f.due_on ?? ""); setMode(says); };
  return (
    <li className={`panel wl-card is-${tone}`} data-testid="wl-fix" id={f.id}>
      <div className="wl-card-top"><div><h3>{f.title}</h3><p className="subtle">{f.place ? <><strong>{f.place}</strong> · </> : null}{fixWho(f)}{isOwn(f) ? "" : ` · No. ${f.number}`}</p></div>{tone === "fine" ? <span className="wl-chip">{label}</span> : <ToneChip tone={tone}>{label}</ToneChip>}</div>
      {f.words ? <p className="wl-owner-words">{f.words}</p> : null}
      {f.about ? <p className="wl-signed">About {opens ? <GoLink to={`${jobHref(job.job.id, tabOf[f.about.kind])}#${f.about.id}`}>{f.about.name}</GoLink> : f.about.name}</p> : null}
      {f.passed_on?.length ? <ul aria-label="Handed on" className="wl-passed">{f.passed_on.map((next) => <li key={next.id}>Handed on to {next.to ?? "a company that is gone"}: <GoLink to={`${jobHref(job.job.id, "fixes")}#${next.id}`}>{{ open: "still open", fixed: "fixed, look if it is good", not_ours: "they say it is not theirs", checked: "done and good", back: "taken back", dropped: "closed" }[next.status]}</GoLink></li>)}</ul> : null}
      <p className="wl-signed"><small>Found by {f.asked_name}, {formatDateTimeShort(f.asked_at)}</small></p>
      {said.length ? <ul aria-label="What was said" className="wl-talk">{said.map((t, n) => { const { who, what } = talkWords(f, t, today); return <li key={n}><p>{what ? <strong>{who} {what}</strong> : <strong>{who}</strong>}{t.words ? `: ${t.words}` : ""}</p><small>{formatDateTimeShort(t.at)}</small></li>; })}</ul> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mode ? (
        <form className="wl-form" data-testid="wl-say-form" noValidate onSubmit={(event) => { event.preventDefault(); void send(mode); }}>
          {mode === "day" ? <div className="wl-field"><label className="auth-label" htmlFor={`${id}-day`}>Fixed by</label><input className="auth-input" id={`${id}-day`} min={today} onChange={(event) => setDay(event.target.value)} type="date" value={day} /></div> : null}
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-say`}>{sayWords[mode].label}</label><textarea className="auth-input" id={`${id}-say`} maxLength={1000} onChange={(event) => setWords(event.target.value)} rows={2} value={words} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Sending..." : mode === "fixed" || mode === "checked" ? <><Check aria-hidden="true" size={18} /> {sayWords[mode].send}</> : sayWords[mode].send}</button><button className="icon-btn" disabled={busy} onClick={() => { setMode(""); setError(""); }} type="button">Close</button></div>
        </form>
      ) : steps.length ? <div className="client-control-row">{steps.map((says) => <button aria-label={`${sayWords[says].button}: ${f.title}`} className="icon-btn" key={says} onClick={() => press(says)} type="button">{sayWords[says].button}</button>)}{mayHandOn(f, job.companies.filter((company) => company.ask)) ? <button aria-label={`Hand on: ${f.title}`} className="icon-btn" onClick={onHandOn} type="button">Hand on</button> : null}</div> : null}
    </li>
  );
}
