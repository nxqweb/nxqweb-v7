import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addDaysToDateKey, localDateKey } from "../../lib/bookingTime";
import type { ReceptionistGateway } from "../../lib/receptionist";
import { buildWeek, EVENT_TITLE_MAX, formFromEvent, isOwnEvent, newEventForm, readEventForm, weekStart, type CalendarData, type EventForm } from "../../lib/receptionistTab";
import { CalendarLink } from "./CalendarLink";
import { ConnectCalendar } from "./ConnectCalendar";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

const DAY = 86_400_000;
export function ReceptionistCalendar({ gateway }: { gateway: ReceptionistGateway }) {
  const [week, setWeek] = useState(0); // weeks from this one
  const [data, setData] = useState<CalendarData | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<EventForm | null>(null);
  const [problem, setProblem] = useState("");
  const [removing, setRemoving] = useState(false);
  const { busy, notice, error, run } = useSaving();
  const latest = useRef(0);

  const read = useCallback(async () => {
    const turn = ++latest.current;
    // A day more on each side, because the business can be in another time zone than this device.
    const from = Date.now() + (week * 7 - 8) * DAY;
    try { const next = await gateway.calendar(new Date(from).toISOString(), new Date(from + 17 * DAY).toISOString()); if (turn === latest.current) { setData(next); setNowMs(Date.now()); setFailed(false); } }
    catch { if (turn === latest.current) setFailed(true); }
  }, [gateway, week]);
  useEffect(() => { void read(); }, [read]);

  const zone = data?.timeZone ?? "UTC";
  const today = localDateKey(nowMs, zone);
  const start = addDaysToDateKey(weekStart(today), week * 7);
  const days = useMemo(() => (data ? buildWeek(data, start, nowMs) : []), [data, start, nowMs]);
  const title = `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${start}T12:00:00Z`))} to ${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(`${addDaysToDateKey(start, 6)}T12:00:00Z`))}`;

  const open = (next: EventForm) => { setForm(next); setProblem(""); setRemoving(false); window.setTimeout(() => document.getElementById("event-title")?.focus(), 0); };
  async function save() {
    if (!form) return;
    const result = readEventForm(form, zone);
    setProblem(result.problem);
    if (!result.input) return;
    const input = result.input;
    if (await run(() => gateway.saveEvent(input), input.blocksBooking && data?.hasBooking ? "Saved. Nobody can book that time on your website." : "Saved.")) { setForm(null); await read(); }
  }
  const set = (change: Partial<EventForm>) => setForm((old) => (old ? { ...old, ...change } : old));
  return (
    <>
      <section className="panel panel-wide" aria-labelledby="receptionist-calendar-title">
        <div className="receptionist-calendar-head">
          <h2 id="receptionist-calendar-title">Calendar</h2>
          <div className="receptionist-call-actions">
            <button aria-label="Week before" className="icon-btn" onClick={() => setWeek(week - 1)} type="button"><ChevronLeft aria-hidden="true" size={18} /></button>
            <button className="icon-btn" disabled={week === 0} onClick={() => setWeek(0)} type="button">This week</button>
            <button aria-label="Week after" className="icon-btn" onClick={() => setWeek(week + 1)} type="button"><ChevronRight aria-hidden="true" size={18} /></button>
          </div>
        </div>
        <p className="subtle">{title}. Times are in {zone.replace(/_/g, " ")}.</p>
        <SavingWords error={error} notice={notice} />
        {failed ? <div className="auth-error" role="alert">Your calendar could not be loaded right now. <button className="icon-btn" onClick={() => void read()} type="button">Try again</button></div> : null}
        {!data && !failed ? <div className="empty-state" role="status">Loading...</div> : null}
        {data ? (
          <ol className="receptionist-week" data-testid="receptionist-week">
            {days.map((day) => (
              <li className="receptionist-day" data-today={day.isToday || undefined} key={day.dateKey}>
                <div className="receptionist-day-head"><strong>{day.label}</strong>{day.dateKey >= today ? <button aria-label={`Add to ${day.label}`} className="receptionist-add" onClick={() => open(newEventForm(day.dateKey))} type="button">+</button> : null}</div>
                {day.items.length === 0 ? <span className="subtle">Free</span> : null}
                {day.items.map((item) => {
                  const words = <><small>{item.time}</small><b>{item.title}</b>{item.detail ? <small>{item.detail}</small> : null}</>;
                  return item.event && isOwnEvent(item.event)
                    ? <button className="receptionist-item" data-kind={item.kind} key={item.key} onClick={() => open(formFromEvent(item.event!, zone))} type="button">{words}</button>
                    : item.event ? <div className="receptionist-item" data-kind={item.kind} key={item.key}>{words}</div>
                      : <a className="receptionist-item" data-kind={item.kind} href="/client/booking" key={item.key}>{words}</a>;
                })}
              </li>
            ))}
          </ol>
        ) : null}
        {data && !form ? <button className="wide-btn" onClick={() => open(newEventForm(week === 0 ? today : start))} type="button">Block time or add an event</button> : null}
        {form ? (
          <form className="settings-card receptionist-event-form" data-testid="receptionist-event-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <h3>{form.id ? "Change this" : "Block time or add an event"}</h3>
            <label className="auth-label" htmlFor="event-title">What is it? <small>(optional, only you see this)</small></label>
            <input className="auth-input" id="event-title" maxLength={EVENT_TITLE_MAX} onChange={(event) => set({ title: event.target.value })} placeholder="Lunch, vacation, dentist" value={form.title} />
            <label className="settings-card"><span>All day</span><input checked={form.allDay} onChange={(event) => set({ allDay: event.target.checked })} type="checkbox" /></label>
            <div className="receptionist-times">
              <div><label className="auth-label" htmlFor="event-from">From</label><input className="auth-input" id="event-from" onChange={(event) => set({ fromDate: event.target.value, ...(event.target.value > form.toDate ? { toDate: event.target.value } : {}) })} required type="date" value={form.fromDate} /></div>
              {form.allDay ? null : <div><label className="auth-label" htmlFor="event-from-time">Start time</label><input className="auth-input" id="event-from-time" onChange={(event) => set({ fromTime: event.target.value })} required type="time" value={form.fromTime} /></div>}
              <div><label className="auth-label" htmlFor="event-to">To</label><input className="auth-input" id="event-to" min={form.fromDate} onChange={(event) => set({ toDate: event.target.value })} required type="date" value={form.toDate} /></div>
              {form.allDay ? null : <div><label className="auth-label" htmlFor="event-to-time">End time</label><input className="auth-input" id="event-to-time" onChange={(event) => set({ toTime: event.target.value })} required type="time" value={form.toTime} /></div>}
            </div>
            <label className="settings-card"><span>Nobody can book this time</span><input checked={form.blocksBooking} onChange={(event) => set({ blocksBooking: event.target.checked })} type="checkbox" /></label>
            {problem ? <div className="auth-error" role="alert" data-testid="event-problem">{problem}</div> : null}
            <div className="receptionist-call-actions">
              <button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : "Save"}</button>
              <button className="icon-btn" onClick={() => setForm(null)} type="button">Cancel</button>
              {form.id ? (removing
                ? <button className="icon-btn danger" disabled={busy} onClick={() => { const id = form.id!; void run(() => gateway.deleteEvent(id), "Deleted.").then(async (ok) => { if (ok) { setForm(null); await read(); } }); }} type="button">Yes, delete it</button>
                : <button className="icon-btn" onClick={() => setRemoving(true)} type="button">Delete</button>) : null}
            </div>
          </form>
        ) : null}
      </section>
      {gateway.calendars ? <ConnectCalendar connector={gateway.calendars} onChanged={read} timeZone={zone} /> : null}
      <CalendarLink gateway={gateway} />
    </>
  );
}
