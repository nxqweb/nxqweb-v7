import { useCallback, useEffect, useRef, useState } from "react";
import { AGREE_GOOGLE, AGREE_WORDS, CALENDAR_NAMES, calendarProblem, connectionSentence, LINK_STEPS, readGoogleReturn, type CalendarConnection, type CalendarConnector, type CalendarSource, type ConnectAnswer } from "../../lib/calendarConnections";

// Connect the calendar the business already uses. Our own calendar works without any of this, and the page says so first.
export function ConnectCalendar({ connector, timeZone, onChanged }: { connector: CalendarConnector; timeZone: string; onChanged?: () => void }) {
  const [list, setList] = useState<CalendarConnection[] | null>(null);
  const [readAt, setReadAt] = useState(() => Date.now());
  const [failed, setFailed] = useState(false);
  const [choice, setChoice] = useState<CalendarSource | null>(null);
  const [link, setLink] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<CalendarSource | null>(null);
  const cameBack = useRef(false);

  const read = useCallback(async () => {
    try { setList(await connector.list()); setReadAt(Date.now()); setFailed(false); } catch { setFailed(true); }
  }, [connector]);
  const run = useCallback(async (work: () => Promise<ConnectAnswer>, done: string): Promise<ConnectAnswer | null> => {
    setBusy(true); setNotice(""); setError("");
    try {
      const answer = await work();
      if (!answer.ok) { setError(calendarProblem(answer.reason)); return null; }
      if (done) { setNotice(done); await read(); onChanged?.(); }
      return answer;
    } catch { setError(calendarProblem(undefined)); return null; }
    finally { setBusy(false); }
  }, [onChanged, read]);

  useEffect(() => {
    if (cameBack.current) return;
    const back = readGoogleReturn(window.location.search);
    if (!back) { void read(); return; }
    // Taken out of the address at once: the code works one time, and a reload must not send it again.
    cameBack.current = true;
    const url = new URL(window.location.href); ["code", "state", "scope", "error", "authuser", "prompt", "hd"].forEach((name) => url.searchParams.delete(name)); url.searchParams.set("part", "calendar");
    window.history.replaceState(null, "", url);
    void run(() => connector.finishGoogle(back.code, back.state), "Google Calendar is connected.").then(() => read());
  }, [connector, read, run]);

  const pick = (source: CalendarSource | null) => { setChoice(source); setLink(""); setAgreed(false); setError(""); setNotice(""); };
  async function saveLink() {
    if (!agreed) { setError(calendarProblem("agree_first")); return; }
    if (!link.trim()) { setError(calendarProblem("link_missing")); return; }
    if (await run(() => connector.connectLink(link, timeZone), "Connected. Times that are busy there can no longer be booked here.")) pickQuietly();
  }
  const pickQuietly = () => { setChoice(null); setLink(""); setAgreed(false); };
  async function signIn() {
    if (!agreed) { setError(calendarProblem("agree_first")); return; }
    const answer = await run(() => connector.startGoogle(), "");
    if (answer?.url && answer.url.startsWith("https://accounts.google.com/")) window.location.assign(answer.url);
  }
  const connected = new Set(list?.map((item) => item.source));
  return (
    <section className="panel panel-wide" aria-labelledby="receptionist-connect-title" data-testid="connect-calendar">
      <h2 id="receptionist-connect-title">Do you already use another calendar?</h2>
      <p>You don't have to. The calendar on this page works by itself. If you live in Google, Apple or Outlook, connect it, and times that are busy there can't be booked here.</p>
      {notice ? <div className="notice-card" role="status" data-testid="connect-notice">{notice}</div> : null}
      {error ? <div className="auth-error" role="alert" data-testid="connect-error">{error}</div> : null}
      {failed ? <div className="notice-card warning" role="alert">Your connected calendars could not be loaded. <button className="icon-btn" onClick={() => void read()} type="button">Try again</button></div> : null}
      <ul className="assistant-list">
        {list?.map((item) => {
          const words = connectionSentence(item, readAt);
          return (
            <li className="settings-card" data-testid="connected-calendar" key={item.source}>
              <p>{words.text}</p>
              <div className="receptionist-call-actions">
                {item.status === "stopped" ? <button className="icon-btn" disabled={busy} onClick={() => pick(item.source)} type="button">Connect again</button>
                  : <button className="icon-btn" disabled={busy} onClick={() => void run(() => connector.look(), "Looked again.")} type="button">Look again now</button>}
                {removing === item.source
                  ? <button className="icon-btn danger" disabled={busy} onClick={() => void run(() => connector.remove(item.source), `${CALENDAR_NAMES[item.source]} is disconnected, and its times are deleted here.`).then(() => setRemoving(null))} type="button">Yes, disconnect it</button>
                  : <button className="icon-btn" onClick={() => setRemoving(item.source)} type="button">Disconnect</button>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="receptionist-choices" role="group" aria-label="Which calendar do you use?">
        {(Object.keys(CALENDAR_NAMES) as CalendarSource[]).filter((source) => !connected.has(source) || choice === source).map((source) => (
          <button aria-pressed={choice === source} className="icon-btn" key={source} onClick={() => pick(choice === source ? null : source)} type="button">{CALENDAR_NAMES[source]}</button>
        ))}
      </div>
      {choice ? (
        <form className="settings-card receptionist-event-form" data-testid="connect-form" onSubmit={(event) => { event.preventDefault(); void saveLink(); }}>
          <h3>Connect {CALENDAR_NAMES[choice]}</h3>
          <label className="receptionist-agree"><input checked={agreed} onChange={(event) => setAgreed(event.target.checked)} type="checkbox" /><span>{AGREE_WORDS}{choice === "google" && connector.googleSignIn ? ` ${AGREE_GOOGLE}` : ""}</span></label>
          {choice === "google" && connector.googleSignIn ? (
            <>
              <button className="wide-btn" disabled={busy} onClick={() => void signIn()} type="button">Sign in with Google</button>
              <p className="subtle">Or use the private link instead. It only reads, and nothing is written to your Google account.</p>
            </>
          ) : null}
          <ol>{LINK_STEPS[choice].steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="subtle">{LINK_STEPS[choice].note}</p>
          <label className="auth-label" htmlFor="connect-link">Your private link</label>
          <input autoComplete="off" className="auth-input" id="connect-link" inputMode="url" onChange={(event) => setLink(event.target.value)} spellCheck={false} value={link} />
          <p className="subtle">We look every 15 minutes, but your calendar app can take a few hours to put new things behind the link.</p>
          <div className="receptionist-call-actions">
            <button className={choice === "google" && connector.googleSignIn ? "icon-btn" : "wide-btn"} disabled={busy} type="submit">{busy ? "Reading your calendar..." : "Connect with the link"}</button>
            <button className="icon-btn" onClick={() => pick(null)} type="button">Cancel</button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
