import { useCallback, useEffect, useId, useRef, useState } from "react";
import { NotebookPen, Plus } from "lucide-react";
import { formatDateTimeShort } from "../../lib/format";
import { addDays, countedTo, dayOf, dayWords, seenByChoices, upper, type LinkDay, type LinkDays, type LinkJob, type SeenBy } from "../../lib/webLink";
import { addLines, byDay, dayDetails, dayFacts, dayHints, dayMerge, dayStart, hoursWords, lateWritten, missingPages, openUntil, skyWords, type DayForm } from "../../lib/webLinkDays";
import type { LinkApi } from "../../lib/webLinkApi";
import { ToneChip } from "./linkParts";

/** The daily log: what happened on site, one page per company and day. Read from its own place in the database, because a long job has thousands of pages. */
export function LinkLog({ api, job, now, onChanged }: { api: LinkApi; job: LinkJob; now: Date; onChanged: (said: string) => Promise<void> }) {
  const today = dayOf(now), last = countedTo(job, dayOf(now)), jobId = job.job.id;
  const [log, setLog] = useState<LinkDays | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState<{ day: string; page: LinkDay | null } | null>(null);
  const [other, setOther] = useState<string | null>(null); // picking another day than today
  const asked = useRef(0), oldest = useRef("");
  const load = useCallback(async () => {
    const mine = ++asked.current;
    let all: LinkDays = { older: false, pages: [] };
    do { // as far back as was on the screen, so a page somebody just added to does not disappear
      const found = await api.days(jobId, all.pages.length ? addDays(all.pages[all.pages.length - 1].day, -1) : null);
      if (mine !== asked.current) return;
      if (!found.ok) { setError(found.message); return; }
      all = { older: found.value.older, pages: [...all.pages, ...found.value.pages] };
    } while (all.older && all.pages.length && oldest.current && all.pages[all.pages.length - 1].day > oldest.current);
    setLog(all); setError("");
  }, [api, jobId]);
  useEffect(() => { void load(); }, [load, now]); // now is new after every look at the job: Refresh, and coming back to the page
  async function older() {
    if (!log?.pages.length) return;
    setBusy(true);
    const mine = ++asked.current, found = await api.days(jobId, addDays(log.pages[log.pages.length - 1].day, -1));
    setBusy(false);
    if (mine !== asked.current) return;
    if (found.ok) { oldest.current = found.value.pages.at(-1)?.day ?? oldest.current; setLog({ older: found.value.older, pages: [...log.pages, ...found.value.pages] }); } else setError(found.message);
  }
  /** Our own page of one day, also when it is older than what is on the screen. undefined: could not be looked up. */
  const ourPage = async (day: string): Promise<LinkDay | null | undefined> => { const found = await api.days(jobId, day); if (found.ok) return found.value.pages.find((page) => page.mine && page.day === day) ?? null; setError(found.message); return undefined; };
  async function write(day: string) {
    if (!day) { setError("Pick a day."); return; }
    if (day > today) { setError("This day is still to come."); return; }
    if (day > last) { setError(`The job was done ${dayWords(last, today)}. Pick that day or an earlier one.`); return; }
    setBusy(true); setError("");
    const page = await ourPage(day);
    setBusy(false);
    if (page === undefined) return;
    if (page?.signed_at) { setError(`Your page for ${dayWords(day, today)} is handed in already. Add to it below${log?.pages.some((shown) => shown.id === page.id) ? "" : ", after opening the older days"}.`); return; }
    setOther(null); setWriting({ day, page });
  }
  const done = async (said: string) => { setWriting(null); await Promise.all([onChanged(said), load()]); };
  const todays = log?.pages.find((page) => page.mine && page.day === today), days = byDay(log?.pages ?? []);
  // For the one running the job yesterday counts too when nobody handed anything in, so the day is there without a page.
  const yesterday = addDays(today, -1);
  const missing = (day: string) => missingPages(job, log?.pages ?? [], day, today);
  if (log && !days.some((d) => d.day === yesterday) && missing(yesterday).length) days.splice(days.filter((d) => d.day > yesterday).length, 0, { day: yesterday, pages: [] });
  return (
    <>
      <div className="panel wl-head"><h2>Daily log</h2>
        {log && !writing ? <div className="client-control-row">{todays?.signed_at || last < today ? null : <button className="wide-btn" disabled={busy} onClick={() => void write(today)} type="button"><NotebookPen aria-hidden="true" size={18} /> {todays ? "Go on with today's page" : "Write today's page"}</button>}
          <button className="icon-btn" disabled={busy} onClick={() => { setError(""); setOther(other === null ? (last < yesterday ? last : yesterday) : null); }} type="button">Another day</button></div> : null}
        {other !== null && !writing ? <form className="wl-form wl-pick-day" noValidate onSubmit={(event) => { event.preventDefault(); void write(other); }}><div className="wl-field"><label className="auth-label" htmlFor="wl-log-day">Which day</label><input className="auth-input" id="wl-log-day" max={last} onChange={(event) => setOther(event.target.value)} type="date" value={other} /></div><button className="icon-btn" disabled={busy} type="submit">Open this day</button></form> : null}
      </div>
      {error ? <div className="auth-error" role="alert">{error}{log ? null : <> <button className="icon-btn" onClick={() => void load()} type="button">Try again</button></>}</div> : null}
      {writing ? <section className="panel panel-wide"><h3>{upper(dayWords(writing.day, today))}</h3><DayWrite api={api} day={writing.day} job={job} key={writing.day} look={() => ourPage(writing.day)} onClose={() => setWriting(null)} onDone={done} page={writing.page} today={today} /></section> : null}
      {!log && !error ? <div className="empty-state" role="status">Loading…</div> : null}
      {log && !days.length && !writing ? <div className="empty-state" data-testid="wl-no-days">No pages yet. A few lines every evening are worth a lot later: who was here, what got done, what held you up.</div> : null}
      {days.map(({ day, pages }) => { const out = missing(day); return (
        <section aria-labelledby={`wl-day-${day}`} data-testid="wl-log-day" key={day}>
          <h3 className="wl-group" id={`wl-day-${day}`}>{upper(dayWords(day, today))}</h3>
          <ul className="wl-cards">{pages.map((page) => <Page api={api} job={job} key={page.id} now={now} onChanged={done} onWrite={() => void write(page.day)} page={page} today={today} />)}</ul>
          {out.length ? <p className="notice-card" data-testid="wl-missing">Nothing handed in to you yet by {out.join(", ")}. They had work planned here that day.</p> : null}
        </section>); })}
      {log?.older ? <button className="icon-btn" disabled={busy} onClick={() => void older()} type="button">Show older days</button> : null}
    </>
  );
}

function DayWrite({ api, day, job, look, onClose, onDone, page, today }: { api: LinkApi; day: string; job: LinkJob; look: () => Promise<LinkDay | null | undefined>; onClose: () => void; onDone: (said: string) => Promise<void>; page: LinkDay | null; today: string }) {
  const id = useId(), side = job.seat.side;
  const [base, setBase] = useState(page); // the page as it was when what is typed here began
  const [form, setForm] = useState<DayForm>(() => dayStart(page, side));
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (more: Partial<DayForm>) => { setSure(false); setForm((before) => ({ ...before, ...more })); };
  const hints = dayHints(job, day), runner = job.companies.find((company) => company.side === "runner")?.name ?? "the company running the job";
  const fresh = hints.done.filter((line) => !form.done.includes(line));
  async function save(handIn: boolean) {
    const ready = dayDetails(base, form, side, handIn);
    if ("problem" in ready) { setError(ready.problem); setSure(false); return; }
    if (handIn && !sure) { setError(""); setSure(true); return; }
    setBusy(true); setError("");
    const saved = await api.saveDay(job.job.id, day, ready.details, handIn);
    if (saved.ok) { await onDone(handIn ? "Handed in." : "Saved. Only your company sees it until you hand it in."); return; }
    setSure(false);
    if (saved.hint === "link_changed") {
      const theirs = await look();
      if (theirs?.signed_at) setError("A colleague handed this day in a moment ago. Copy what you typed, close this and add it to the page.");
      else if (theirs) { setForm(dayMerge(base, theirs, form, side)); setBase(theirs); setError("A colleague wrote on this page a moment ago. Their words are in now, and yours are still here. Look at it and save again."); }
      else { setBase(null); setError("A colleague threw this page away a moment ago. What you typed is still here. Save again to keep it."); }
    } else setError(saved.message);
    setBusy(false);
  }
  const area = (key: "done" | "held_up" | "visitors" | "safety", label: string, rows: number, max: number, hint = "") => <div className="wl-field wl-field-wide"><label className="auth-label" htmlFor={`${id}-${key}`}>{label}</label><textarea aria-describedby={hint ? `${id}-${key}-hint` : undefined} className="auth-input" id={`${id}-${key}`} maxLength={max} onChange={(event) => set({ [key]: event.target.value })} rows={rows} value={form[key]} />{hint ? <small className="subtle" id={`${id}-${key}-hint`}>{hint}</small> : null}</div>;
  return (
    <form className="wl-form" data-testid="wl-day-form" noValidate onSubmit={(event) => { event.preventDefault(); void save(true); }}>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <div className="wl-fields">
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-sky`}>The weather</label><select className="auth-input" id={`${id}-sky`} onChange={(event) => set({ sky: event.target.value })} value={form.sky}><option value="">Pick one</option>{Object.entries(skyWords).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-temp`}>How warm or cold</label><input autoComplete="off" className="auth-input" id={`${id}-temp`} maxLength={40} onChange={(event) => set({ temperature: event.target.value })} placeholder="For example 41 to 55 °F" type="text" value={form.temperature} /></div>
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-people`}>Your people on site</label><input autoComplete="off" className="auth-input" id={`${id}-people`} inputMode="numeric" maxLength={4} onChange={(event) => set({ people: event.target.value })} type="text" value={form.people} />{hints.people && form.people !== String(hints.people) ? <button className="icon-btn" onClick={() => set({ people: String(hints.people) })} type="button">As planned: {hints.people}</button> : null}</div>
        {area("done", "What got done", 4, 4000)}
      </div>
      {fresh.length ? <div className="client-control-row wl-hints"><button className="icon-btn" onClick={() => set({ done: addLines(form.done, fresh) })} type="button"><Plus aria-hidden="true" size={16} /> Put in from the job: {fresh.length === 1 ? fresh[0] : `${fresh.length} lines`}</button></div> : null}
      <div className="wl-fields">
        {area("held_up", "What held you up", 2, 2000)}
        <div className="wl-field"><label className="auth-label" htmlFor={`${id}-hours`}>Hours lost that day</label><input autoComplete="off" className="auth-input" id={`${id}-hours`} inputMode="decimal" maxLength={5} onChange={(event) => set({ hours_lost: event.target.value })} type="text" value={form.hours_lost} /></div>
        {area("visitors", "Visitors and inspections", 1, 1000)}
      </div>
      <label className="wl-tick"><input checked={form.hurt} onChange={(event) => set({ hurt: event.target.checked })} type="checkbox" /><span>Somebody was hurt, or it was close</span></label>
      {form.hurt || form.safety ? <div className="wl-fields">{area("safety", "What happened", 2, 2000, `No names and nothing about anybody's health. ${side === "runner" ? "Only your company reads this part." : form.seen_by === "own" ? "Only your company reads this part." : `Only your company and ${runner} read this part.`} It doesn't replace a report you have to make.`)}</div> : null}
      <div className="wl-field wl-day-seen"><label className="auth-label" htmlFor={`${id}-seen`}>Who may read it once it is handed in</label><select className="auth-input" id={`${id}-seen`} onChange={(event) => set({ seen_by: event.target.value as SeenBy })} value={form.seen_by}>{seenByChoices(side, runner).map((choice) => <option key={choice.value} value={choice.value}>{choice.value === "job" ? "The company running the job and all partners" : choice.label}</option>)}</select></div>
      {sure ? <p className="notice-card" data-testid="wl-sure" role="status">It gets your name and the time. For an hour you can still open it again. After that nobody can change it, only add to it.</p> : <p className="subtle">{day === today ? "Until you hand it in, only your company sees it." : "It will show when it was handed in."}</p>}
      <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : sure ? "Yes, hand it in" : "Hand it in"}</button><button className="icon-btn" disabled={busy} onClick={() => void save(false)} type="button">Save for later</button><button className="icon-btn" disabled={busy} onClick={onClose} type="button">Close</button></div>
    </form>
  );
}

function Page({ api, job, now, onChanged, onWrite, page, today }: { api: LinkApi; job: LinkJob; now: Date; onChanged: (said: string) => Promise<void>; onWrite: () => void; page: LinkDay; today: string }) {
  const id = useId();
  const [mode, setMode] = useState<"" | "add" | "drop">("");
  const [words, setWords] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const facts = dayFacts(page), open = !page.signed_at, until = openUntil(page, now), late = lateWritten(page), name = page.company ?? "A company that is gone", day = dayWords(page.day, today);
  async function run(work: ReturnType<LinkApi["dayBack"]>, said: string) {
    setBusy(true); setError("");
    const answer = await work;
    setBusy(false);
    if (answer.ok) { setMode(""); setWords(""); await onChanged(said); } else setError(answer.message);
  }
  const part = (title: string, text: string | null | undefined) => (text ? <div className="wl-log-part"><h5>{title}</h5><p>{text}</p></div> : null);
  return (
    <li className={`panel wl-card${page.hurt ? " is-risk" : ""}`} data-testid="wl-page" id={page.id}>
      <div className="wl-card-top"><div><h4>{name}</h4>{facts.length ? <p className="subtle">{facts.join(" · ")}</p> : null}</div>{open ? <span className="wl-chip">Not handed in yet</span> : page.hurt ? <ToneChip tone="risk">Somebody was hurt, or close</ToneChip> : null}</div>
      {part("What got done", page.done)}
      {part(page.hours_lost ? `What held ${page.mine ? "us" : "them"} up, ${hoursWords(page.hours_lost)}` : `What held ${page.mine ? "us" : "them"} up`, page.held_up)}
      {part("Visitors and inspections", page.visitors)}
      {part("What happened", page.safety)}
      {page.added.length ? <ul aria-label="Added later" className="wl-talk">{page.added.map((more, n) => <li key={n}><p><strong>{more.name ?? "Somebody"} added</strong>: {more.words}</p><small>{formatDateTimeShort(more.at)}</small></li>)}</ul> : null}
      <p className="wl-signed"><small>{page.signed_at ? `Handed in by ${page.signed_name}, ${formatDateTimeShort(page.signed_at)}${late ? `. ${late}` : ""}` : `Last written by ${page.written_name ?? "somebody"}`}{page.mine && page.seen_by ? ` · ${page.seen_by === "own" ? "Only our company" : page.seen_by === "job" ? "All partners read it" : `Only we and ${job.companies.find((company) => company.side === "runner")?.name ?? "the company running the job"} read it`}` : ""}</small></p>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {mode === "add" ? (
        <form className="wl-form" noValidate onSubmit={(event) => { event.preventDefault(); if (!words.trim()) { setError("Type what you want to add."); return; } void run(api.addToDay(job.job.id, page.id, words.trim()), "Added."); }}>
          <div className="wl-field"><label className="auth-label" htmlFor={`${id}-add`}>What you want to add</label><textarea className="auth-input" id={`${id}-add`} maxLength={2000} onChange={(event) => setWords(event.target.value)} rows={2} value={words} /></div>
          <div className="client-control-row"><button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : "Add it"}</button><button className="icon-btn" disabled={busy} onClick={() => { setMode(""); setError(""); }} type="button">Close</button></div>
        </form>
      ) : mode === "drop" ? <div aria-label="Throw this page away?" className="client-control-row" role="group"><span>What is written on it is gone then.</span><button className="icon-btn" disabled={busy} onClick={() => void run(api.dayBack(job.job.id, page.id), "The page is gone.")} type="button">Yes, throw it away</button><button className="icon-btn" disabled={busy} onClick={() => setMode("")} type="button">Keep</button></div>
        : page.mine ? <div className="client-control-row">{open ? <><button aria-label={`Go on with ${day}`} className="icon-btn" onClick={onWrite} type="button">Go on</button><button aria-label={`Throw away ${day}`} className="icon-btn" onClick={() => setMode("drop")} type="button">Throw away</button></>
          : <><button aria-label={`Add to ${day}`} className="icon-btn" onClick={() => setMode("add")} type="button">Add to it</button>{until ? <button aria-label={`Open ${day} again`} className="icon-btn" disabled={busy} onClick={() => void run(api.dayBack(job.job.id, page.id), "Open again. Hand it in when you are done.")} type="button">Open it again, until {until}</button> : null}</>}</div> : null}
    </li>
  );
}
