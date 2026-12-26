import { phoneHref } from "../../lib/bookingToday";
import { formatDuration, formatPhone, outcomeLabel, type ReceptionistCall } from "../../lib/receptionist";

// One call: what it was about, who to call back, and what to do with it.
export function CallCard({ call, busy, onDone, onBlock }: { call: ReceptionistCall; busy: boolean; onDone: (call: ReceptionistCall, done: boolean) => void; onBlock?: (call: ReceptionistCall, blocked: boolean) => void }) {
  const href = phoneHref(call.callerPhone);
  const needsAnswer = call.status === "finished" && (call.hasLead || call.hasBookingRequest);
  const urgent = call.urgency === "urgent" || call.urgency === "emergency";
  return (
    <li className="settings-card receptionist-call" data-done={call.done || undefined} data-testid="receptionist-call">
      <div className="receptionist-call-head">
        <strong>{call.callerName || outcomeLabel(call)}</strong>
        {urgent && !call.done ? <span className="receptionist-mark" data-tone="red">{call.urgency === "emergency" ? "Emergency" : "Urgent"}</span> : null}
        {call.done ? <span className="receptionist-mark" data-tone="green">Done</span> : null}
      </div>
      <p className="subtle">{[call.callerName ? outcomeLabel(call) : "", call.startedAt ? new Date(call.startedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "", formatDuration(call.durationSeconds)].filter(Boolean).join(" · ")}</p>
      {call.summary || call.message ? <p>{call.summary || call.message}</p> : null}
      {call.loopStopped ? <p className="subtle">This call came round again, so the assistant took a message and did not pass it on a second time.</p> : null}
      <div className="receptionist-call-actions">
        {href ? <a className="icon-btn" href={href}>Call {formatPhone(call.callerPhone)}</a> : null}
        {needsAnswer ? <button className="icon-btn" disabled={busy} onClick={() => onDone(call, !call.done)} type="button">{call.done ? "Not done yet" : "Mark as done"}</button> : null}
        {call.hasBookingRequest ? <a className="icon-btn" href="/client/booking">Answer the booking</a> : null}
        {onBlock && !call.callerHidden && call.status !== "active" ? <button className="icon-btn" disabled={busy} onClick={() => onBlock(call, !call.callerBlocked)} type="button">{call.callerBlocked ? "Unblock this caller" : "Block this caller"}</button> : null}
      </div>
    </li>
  );
}
