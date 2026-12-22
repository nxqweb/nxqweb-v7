import { useEffect, useState } from "react";
import { Copy, Mail, MessageSquare, UserCheck } from "lucide-react";
import "../styles/google-local.css";
import { askMessage, friendlyAskError, leaveOutReasons, mailtoLink, recentLabel, smsLink, visitLabel, type AskChannel, type LeaveOutReason, type ReviewAsk, type ReviewAskMark, type ReviewAsksApi, type ReviewAsksState } from "../lib/reviewAsks";

// "Who to ask": customers whose appointment is over. The buttons open the client's own text or mail app with the words ready; nothing is sent from here.
// Everybody is listed and gets the same words. Leaving somebody out needs a neutral reason (Google does not allow asking only happy customers).
export function ReviewAsks({ api, linkSaved }: { api: ReviewAsksApi; linkSaved: string }) {
  const [state, setState] = useState<ReviewAsksState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [opened, setOpened] = useState<{ id: string; channel: AskChannel } | null>(null);
  const [copied, setCopied] = useState("");

  // Read again when the saved link changes, so the messages always carry the current one.
  useEffect(() => {
    let alive = true;
    api.load().then((next) => { if (alive) setState(next); }, () => { if (alive) setError("The list of customers to ask could not be loaded right now. Please try again shortly."); });
    return () => { alive = false; };
  }, [api, linkSaved]);

  async function mark(id: string, value: ReviewAskMark) {
    if (busy) return;
    setBusy(id); setError("");
    try { setState(await api.mark(id, value)); setOpened(null); }
    catch (failure) { setError(friendlyAskError(failure instanceof Error ? failure.message : "")); }
    setBusy("");
  }
  async function copy(person: ReviewAsk, words: string) {
    try { await navigator.clipboard.writeText(words); setCopied(person.appointmentId); setError(""); }
    catch { setCopied(""); setError("Could not copy automatically. Use the message further down this page instead."); }
  }

  if (state && !state.available) return null;
  return (
    <section className="panel panel-wide no-print" data-testid="review-asks">
      <h2>Who to ask</h2>
      <p className="subtle">Customers whose appointment is over. Press a button to open the message on your phone or computer, then send it yourself. Nothing is sent for you.</p>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {!state && !error ? <p className="subtle" role="status">Loading...</p> : null}
      {state && !state.reviewUrl ? <p className="subtle" role="status">Save your review link first. Then this list shows who to ask.</p> : null}
      {state && state.reviewUrl && state.people.length === 0 ? <p className="subtle" role="status">Nobody to ask right now. People show up here after a confirmed appointment ends.</p> : null}
      {state && state.reviewUrl ? <ul className="review-ask-list">{state.people.map((person) => {
        const words = askMessage(person, state.businessName, state.reviewUrl);
        const sms = smsLink(person.phone, words.sms);
        const mail = mailtoLink(person.email, words.subject, words.body);
        const id = person.appointmentId;
        return (
          <li key={id}>
            <div><strong>{person.name}</strong><span className="subtle">{visitLabel(person)}</span></div>
            <div className="review-ask-actions">
              {sms ? <a className="icon-btn" href={sms} onClick={() => setOpened({ id, channel: "text" })}><MessageSquare size={16} /> Text</a> : null}
              {mail ? <a className="icon-btn" href={mail} onClick={() => setOpened({ id, channel: "email" })}><Mail size={16} /> Email</a> : null}
              <button className="icon-btn" type="button" onClick={() => void copy(person, words.sms)}><Copy size={16} /> {copied === id ? "Copied" : "Copy words"}</button>
              <button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void mark(id, { outcome: "asked", channel: "in_person" })}><UserCheck size={16} /> Asked in person</button>
              <select className="auth-input" aria-label={`Leave ${person.name} out`} value="" disabled={Boolean(busy)} onChange={(event) => { const reason = event.target.value as LeaveOutReason; if (reason) void mark(id, { outcome: "left_out", reason }); }}>
                <option value="">Leave out...</option>
                {leaveOutReasons.map((reason) => <option key={reason.value} value={reason.value}>{reason.label}</option>)}
              </select>
            </div>
            {opened?.id === id ? <div className="review-ask-confirm" role="status">
              <span>Did you send it?</span>
              <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={() => void mark(id, { outcome: "asked", channel: opened.channel })}>Yes, I sent it</button>
              <button className="icon-btn" type="button" onClick={() => setOpened(null)}>Not yet</button>
            </div> : null}
          </li>
        );
      })}</ul> : null}
      {state && state.recent.length > 0 ? <details className="review-ask-recent">
        <summary>Recently done ({state.askedLast30Days} asked in the last 30 days)</summary>
        <ul>{state.recent.map((row) => <li key={row.appointmentId}><span><strong>{row.name}</strong> {recentLabel(row)}</span><button className="icon-btn" type="button" disabled={Boolean(busy)} onClick={() => void mark(row.appointmentId, null)}>Undo</button></li>)}</ul>
      </details> : null}
      <p className="subtle">Ask everyone, not only the happy ones. Google can remove reviews from businesses that pick and choose. Each person is listed once every 6 months at most.</p>
    </section>
  );
}
