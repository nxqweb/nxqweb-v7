import { useCallback, useEffect, useState } from "react";
import { localDateKey } from "../../lib/bookingTime";
import { CALLS_PER_PAGE, statusSentence, type ReceptionistCall, type ReceptionistGateway, type ReceptionistState } from "../../lib/receptionist";
import { buildWeek, type CalendarItem, type ClientNote } from "../../lib/receptionistTab";
import { CallCard } from "./CallCard";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

// The first thing to see: who still needs an answer, what is on the calendar today, and the pinned notes.
export function ReceptionistToday({ gateway, state, onChanged, onOpen }: { gateway: ReceptionistGateway; state: ReceptionistState; onChanged: () => void; onOpen: (part: "setup" | "calls" | "calendar" | "notes" | "settings") => void }) {
  const [todo, setTodo] = useState<ReceptionistCall[] | null>(null);
  const [today, setToday] = useState<CalendarItem[] | null>(null);
  const [pinned, setPinned] = useState<ClientNote[]>([]);
  const [failed, setFailed] = useState(false);
  const { busy, notice, error, run } = useSaving();
  const read = useCallback(async () => {
    const now = Date.now();
    // Each part stands on its own: one that fails does not hide the others.
    const [calls, calendar, notes] = await Promise.allSettled([gateway.calls({ filter: "todo", search: "", before: null }), gateway.calendar(new Date(now - 2 * 86_400_000).toISOString(), new Date(now + 2 * 86_400_000).toISOString()), gateway.notes()]);
    if (calls.status === "fulfilled") setTodo(calls.value);
    if (calendar.status === "fulfilled") setToday(buildWeek(calendar.value, localDateKey(now, calendar.value.timeZone), now)[0].items);
    if (notes.status === "fulfilled") setPinned(notes.value.filter((note) => note.pinned).slice(0, 3));
    setFailed([calls, calendar, notes].some((part) => part.status === "rejected"));
  }, [gateway]);
  useEffect(() => { void read(); }, [read]);

  const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
  const callsToday = state.calls.filter((call) => isToday(call.startedAt));
  // The page holds one page of calls. When all of it is from today there can be more, and the number says so.
  const more = callsToday.length === CALLS_PER_PAGE ? "+" : "";
  const numbers = [
    { label: "Calls today", value: `${callsToday.filter((call) => call.status !== "blocked").length}${more}` },
    { label: "Waiting for you", value: todo ? `${todo.length}${todo.length === CALLS_PER_PAGE ? "+" : ""}` : "" },
    { label: "Spam stopped today", value: callsToday.filter((call) => call.blockedReason === "spam_likely" || call.blockedReason === "caller_blocked").length + more },
  ];
  return (
    <>
      {state.settings.exists && !state.settings.setupDone ? (
        <section className="panel panel-wide" aria-labelledby="receptionist-start-title" data-testid="receptionist-start">
          <h2 id="receptionist-start-title">Set up your phone assistant</h2>
          <p>A few short steps: what it does, when you are open, what it says, and your calendar. Nothing is switched on by this.</p>
          <button className="wide-btn" onClick={() => onOpen("setup")} type="button">Start</button>
        </section>
      ) : null}
      <section className="panel panel-wide" aria-labelledby="receptionist-status-title">
        <h2 id="receptionist-status-title">Today</h2>
        <p data-testid="receptionist-status">{statusSentence(state.settings, state.usage)} {state.settings.enabled ? null : <button className="icon-btn" onClick={() => onOpen("settings")} type="button">Open settings</button>}</p>
        <dl className="receptionist-numbers">{numbers.map((n) => <div key={n.label}><dt>{n.label}</dt><dd>{n.value}</dd></div>)}</dl>
        {failed ? <div className="notice-card warning" role="alert">Some of today could not be loaded. <button className="icon-btn" onClick={() => void read()} type="button">Try again</button></div> : null}
      </section>
      <section className="panel panel-wide" aria-labelledby="receptionist-todo-title">
        <h2 id="receptionist-todo-title">Waiting for you</h2>
        <SavingWords error={error} notice={notice} />
        {todo?.length === 0 ? <div className="empty-state">Nothing is waiting. Nice.</div> : null}
        <ul className="assistant-list">
          {todo?.slice(0, 5).map((call) => <CallCard busy={busy} call={call} key={call.id} onDone={(item, done) => void run(() => gateway.markDone(item.id, done), "Marked as done.").then(async (ok) => { if (ok) { await read(); onChanged(); } })} />)}
        </ul>
        {todo && todo.length > 5 ? <button className="icon-btn" onClick={() => onOpen("calls")} type="button">See all your calls</button> : null}
      </section>
      <section className="panel panel-wide" aria-labelledby="receptionist-day-title">
        <h2 id="receptionist-day-title">On your calendar today</h2>
        {today?.length === 0 ? <div className="empty-state">Nothing today.</div> : null}
        <div className="receptionist-day-list">{today?.map((item) => <div className="receptionist-item" data-kind={item.kind} key={item.key}><small>{item.time}</small><b>{item.title}</b>{item.detail ? <small>{item.detail}</small> : null}</div>)}</div>
        <button className="icon-btn" onClick={() => onOpen("calendar")} type="button">Open the calendar</button>
      </section>
      {pinned.length ? (
        <section className="panel panel-wide" aria-labelledby="receptionist-pinned-title">
          <h2 id="receptionist-pinned-title">Pinned notes</h2>
          <ul className="assistant-list">{pinned.map((note) => <li className="settings-card" key={note.id}><p className="receptionist-note-body">{note.body}</p></li>)}</ul>
          <button className="icon-btn" onClick={() => onOpen("notes")} type="button">All notes</button>
        </section>
      ) : null}
    </>
  );
}
