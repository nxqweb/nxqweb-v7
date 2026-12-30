import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { dayOf, daysBetween, dayWords, daysWords, deadlineTone, isDone, lookAhead, rightAt, type LateChain, type LinkDeadline, type LinkJob } from "../../lib/webLink";
import type { LinkApi } from "../../lib/webLinkApi";
import { LineForm } from "./LineForm";
import { HoldsUp, LateNote, RunningLate } from "./LinkLate";
import { ToneChip } from "./linkParts";

const awayWords = (days: number) => (days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${daysWords(days)}`);
const shortDay = (day: string) => { const [y, m, d] = day.split("-").map(Number); const date = new Date(y, m - 1, d, 12); return { name: date.toLocaleDateString("en-US", { weekday: "short" }), date: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }) }; };

export function LinkSchedule({ api, chain, job, now, open, onChanged, onStale }: { api: LinkApi; chain: LateChain; job: LinkJob; now: Date; open: string; onChanged: (said: string) => Promise<void>; onStale: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(open);
  const [old, setOld] = useState(false);
  const today = dayOf(now);
  const weeks = lookAhead(job, now, 3, chain);
  const looksOnly = job.seat.side === "viewer", over = isDone(job);
  const finish = async (said: string) => { setAdding(false); setEditing(""); await onChanged(said); };
  const dates = [...job.deadlines].sort((a, b) => a.due_on.localeCompare(b.due_on));
  const openDates = dates.filter((d) => !d.done_on || d.id === open), done = dates.filter((d) => d.done_on && d.id !== open);
  return (
    <>
      {over ? null : <section aria-labelledby="wl-ahead" className="panel panel-wide" data-testid="wl-ahead">
        <h2 id="wl-ahead">Three weeks ahead</h2>
        {weeks.map((week, n) => (
          <div className="wl-week" key={week[0].day}>
            <h3>{n === 0 ? "This week" : n === 1 ? "Next week" : "In two weeks"}</h3>
            <ol className="wl-days">{week.map((day) => { const label = shortDay(day.day); return (
              <li className={`wl-day${day.day === today ? " is-today" : ""}${day.day < today ? " is-past" : ""}${day.items.length || day.people ? "" : " is-empty"}`} key={day.day}>
                <p className="wl-day-name"><span>{label.name}</span> <strong>{label.date}</strong>{day.day === today ? <em> today</em> : null}</p>
                {day.people ? <p className="wl-day-people">{day.people} {day.people === 1 ? "person" : "people"} on site</p> : null}
                {day.items.length ? <ul>{day.items.map((item) => <li className={`is-${item.tone}`} key={item.key}>{item.tone === "late" || item.tone === "risk" ? <ToneChip tone={item.tone} /> : null}{item.kind === "deadline" ? <strong>{item.text}</strong> : item.text}{item.company ? <small> {item.company}</small> : null}</li>)}</ul> : null}
              </li>); })}</ol>
          </div>
        ))}
      </section>}
      <div className="panel wl-head"><h2>Dates that count</h2>{!looksOnly && !over && !adding ? <button className="wide-btn" onClick={() => { setAdding(true); setEditing(""); }} type="button"><CalendarPlus size={18} /> Add a date</button> : null}</div>
      {adding ? <section className="panel panel-wide"><h3>A new date</h3><LineForm api={api} job={job} kind="deadline" line={null} onClose={() => setAdding(false)} onDone={finish} /></section> : null}
      {!dates.length ? <div className="empty-state">No dates yet.{looksOnly || over ? "" : " Add the days that matter: a pour, an inspection, the handover."}</div> : null}
      {dates.length && !openDates.length ? <p className="subtle">Every date is done.</p> : null}
      <ul className="wl-cards" data-testid="wl-dates">{openDates.map((d) => <Deadline onStale={onStale} api={api} chain={chain} now={now} d={d} editing={editing === d.id} job={job} key={d.id} onDone={finish} onEdit={(on) => { setAdding(false); setEditing(on ? d.id : ""); }} today={today} />)}</ul>
      {done.length ? <><button aria-expanded={old} className="icon-btn" onClick={() => setOld(!old)} type="button">{old ? "Hide" : "Show"} what is done ({done.length})</button>
        {old ? <ul className="wl-cards">{done.map((d) => <Deadline onStale={onStale} api={api} chain={chain} now={now} d={d} editing={editing === d.id} job={job} key={d.id} onDone={finish} onEdit={(on) => setEditing(on ? d.id : "")} today={today} />)}</ul> : null}</> : null}
    </>
  );
}

function Deadline({ api, chain, now, d, editing, job, onDone, onEdit, today, onStale }: { api: LinkApi; chain: LateChain; now: Date; onStale: () => Promise<void>; d: LinkDeadline; editing: boolean; job: LinkJob; onDone: (said: string) => Promise<void>; onEdit: (on: boolean) => void; today: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tone = isDone(job) && !d.done_on ? "fine" : deadlineTone(d, today);
  const right = rightAt(job, d), over = isDone(job);
  const pushed = d.done_on ? null : chain.because(d.id);
  const after = job.deadlines.find((other) => other.id === d.after_id);
  async function toggle() {
    setBusy(true); setError("");
    const saved = await api.save("deadline", job.job.id, d.id, { done_on: d.done_on ? null : today, version: d.version });
    setBusy(false);
    if (saved.ok) await onDone(d.done_on ? `${d.name} is open again.` : `${d.name} is done.`); else { setError(saved.message); if (saved.hint === "link_changed") await onStale(); }
  }
  return (
    <li className={`panel wl-card is-${tone}`} data-testid="wl-date" id={d.id}>
      <div className="wl-card-top"><div><h3>{d.name}</h3><p className="subtle">{[d.company ? (d.mine ? "your company" : d.company) : "", d.seen_by === "own" ? "only your company sees this" : d.seen_by === "runner" ? "not shared with everybody" : ""].filter(Boolean).join(" · ")}</p></div><ToneChip tone={tone}>{d.done_on ? "Done" : over ? "Left open" : tone === "late" ? `${daysWords(daysBetween(d.due_on, today))} late` : awayWords(daysBetween(today, d.due_on))}</ToneChip></div>
      <p className="subtle">{d.done_on ? `Done ${dayWords(d.done_on, today)}, was due ${dayWords(d.due_on, today)}.` : `Due ${dayWords(d.due_on, today)}.`}{after ? ` Comes after ${after.name}${after.done_on ? ", which is done" : ", which is still open"}.` : ""}</p>
      {pushed ? <p className="wl-why is-risk"><ToneChip tone="risk" /> {pushed.days === null ? "It may move" : `It could be ${daysWords(pushed.days)} late`} because of {pushed.cause}.</p> : null}
      <LateNote id={d.id} job={job} now={now} />
      <HoldsUp held={chain.held("deadline", d.id)} />
      {d.note && !editing ? <p className="wl-own"><strong>Your note:</strong> {d.note}</p> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {editing ? <LineForm api={api} job={job} kind="deadline" line={d} onClose={() => onEdit(false)} onDone={onDone} onStale={onStale} /> : job.seat.side === "viewer" ? null : (
        <div className="client-control-row">
          {right === "all" ? <button aria-label={`${d.done_on ? "Open again" : "It is done"}: ${d.name}`} className="icon-btn" disabled={busy} onClick={() => void toggle()} type="button">{d.done_on ? "Open again" : "It is done"}</button> : null}
          <RunningLate api={api} job={job} kind="deadline" line={d} now={now} onDone={onDone} onStale={onStale} />
          <button aria-label={`${right === "none" ? "Your own note at" : "Change"} ${d.name}`} className="icon-btn" disabled={busy} onClick={() => onEdit(true)} type="button">{right === "none" ? "Your own note" : "Change"}</button>
        </div>
      )}
    </li>
  );
}
