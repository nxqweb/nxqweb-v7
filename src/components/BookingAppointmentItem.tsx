import { useState } from "react";
import { newAppointmentTime, type AppointmentRow, type VisitOutcome } from "../lib/bookingAppointments";
import { formatSlot, localDateKey, localParts } from "../lib/bookingTime";

const clock = (ms: number, zone: string) => formatSlot(ms, zone).replace(/^[A-Za-z]+, [A-Za-z]+ \d+, /, "");
const twoDigits = (n: number) => String(n).padStart(2, "0");

// One confirmed appointment: who, when, and what the business can do with it. Moving and "did they come?" show only when the database can store them (migration 355).
export function BookingAppointmentItem({ appointment, who, details, zone, now, hears, busy, onCancel, onMove, onVisit }: {
  appointment: AppointmentRow; who: string; details: string; zone: string; now: number; hears: boolean; busy: boolean;
  onCancel?: () => void; onMove?: (startIso: string) => Promise<boolean>; onVisit?: (outcome: VisitOutcome) => void;
}) {
  const [moving, setMoving] = useState<{ date: string; time: string } | null>(null);
  const [problem, setProblem] = useState("");
  const started = appointment.startsAtMs <= now;
  const { outcome, id } = appointment;

  function startMoving() {
    const at = localParts(appointment.startsAtMs, zone);
    setProblem(""); setMoving({ date: started ? "" : localDateKey(appointment.startsAtMs, zone), time: `${twoDigits(at.hour)}:${twoDigits(at.minute)}` });
  }
  async function saveMove() {
    if (!moving || !onMove) return;
    const next = newAppointmentTime(moving.date, moving.time, zone, Date.now());
    if ("problem" in next) { setProblem(next.problem); return; }
    setProblem("");
    if (await onMove(next.startIso)) setMoving(null);
  }

  return (
    <li className="settings-card" data-testid="booking-appointment">
      <strong>{clock(appointment.startsAtMs, zone)}</strong> to {clock(appointment.endsAtMs, zone)} · {who}{details}
      {outcome ? <p className="subtle" data-testid="booking-visit">{outcome === "came" ? "They came." : "They did not come."}</p> : null}
      <div className="review-actions">
        {onVisit && started && !outcome ? <>
          <button aria-label={`${who} came`} className="icon-btn" type="button" disabled={busy} onClick={() => onVisit("came")}>They came</button>
          <button aria-label={`${who} did not come`} className="icon-btn" type="button" disabled={busy} onClick={() => onVisit("no_show")}>Did not come</button>
        </> : null}
        {onVisit && outcome ? <button aria-label={`Undo the note for ${who}`} className="icon-btn" type="button" disabled={busy} onClick={() => onVisit("")}>Undo</button> : null}
        {onMove && !moving && outcome !== "came" ? <button aria-label={`${started ? "Give a new time to" : "Move the appointment for"} ${who}`} className="icon-btn" type="button" disabled={busy} onClick={startMoving}>{started ? "New time" : "Move"}</button> : null}
        {onCancel && !moving && !(onVisit && started) ? <button aria-label={`Cancel the appointment for ${who}`} className="icon-btn" type="button" disabled={busy} onClick={onCancel}>Cancel appointment</button> : null}
      </div>
      {moving ? (
        <div data-testid="booking-move">
          <label className="auth-label" htmlFor={`move-date-${id}`}><span>New day</span></label>
          <input className="auth-input" id={`move-date-${id}`} min={localDateKey(now, zone)} type="date" value={moving.date} onChange={(e) => setMoving({ ...moving, date: e.target.value })} />
          <label className="auth-label" htmlFor={`move-time-${id}`}><span>New start time</span></label>
          <input className="auth-input" id={`move-time-${id}`} step={300} type="time" value={moving.time} onChange={(e) => setMoving({ ...moving, time: e.target.value })} />
          <p className="subtle">It stays as long as it was. {hears ? "The customer gets an email with the new time." : "Agree on the new time with the customer first: we do not message them."}</p>
          {problem ? <p className="auth-error" role="alert">{problem}</p> : null}
          <div className="review-actions">
            <button className="wide-btn" type="button" disabled={busy} onClick={() => void saveMove()}>{busy ? "Moving..." : "Move it"}</button>
            <button className="icon-btn" type="button" disabled={busy} onClick={() => setMoving(null)}>Keep the old time</button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
