import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Phone } from "lucide-react";
import {
  canTurnOn, checkSettingsInput, emptyReceptionistState, formatDuration, friendlyReceptionistError, greetingPreview, normalizePhone, outcomeLabel, parseKeywords, statusSentence, usageView,
  type ReceptionistGateway, type ReceptionistState,
} from "../lib/receptionist";

// "My calls": the business sees what its phone assistant did, turns it on or off, and sets the number calls are passed to. It never places a call.
// Only the Terium owner can allow it and set the minutes; this page can always turn it OFF.
export function ClientReceptionist({ gateway }: { gateway: ReceptionistGateway | null }) {
  const [state, setState] = useState<ReceptionistState>(emptyReceptionistState);
  const [loaded, setLoaded] = useState(false);
  const [loadFinished, setLoadFinished] = useState(false);
  const [refreshWarning, setRefreshWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [handoff, setHandoff] = useState("");
  const [keywords, setKeywords] = useState("");
  const [preview, setPreview] = useState("");
  const dirtyRef = useRef(false);

  const reload = useCallback(async () => {
    if (!gateway) { setLoadFinished(true); return true; }
    try {
      const next = await gateway.load();
      setState(next);
      if (!dirtyRef.current) { setName(next.settings.greetingName); setHandoff(next.settings.handoffNumber); setKeywords(next.settings.urgentKeywords.join(", ")); }
      setLoaded(true); setRefreshWarning(false); setLoadFinished(true);
      return true;
    } catch {
      setRefreshWarning(true); setLoadFinished(true);
      return false;
    }
  }, [gateway]);
  useEffect(() => { void reload(); }, [reload]);

  async function run(input: Parameters<ReceptionistGateway["save"]>[0], done: string) {
    if (!gateway || busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await gateway.save(input);
      if (!result.ok) { setError(friendlyReceptionistError(result.reason)); setBusy(false); return false; }
    } catch (failure) { setError(friendlyReceptionistError(failure)); setBusy(false); return false; }
    const refreshed = await reload();
    setNotice(refreshed ? done : `${done} (The page could not be refreshed. Press "Try again" below.)`);
    setBusy(false);
    return true;
  }
  // The switch saves ONLY on/off; text typed below is not saved by accident.
  const setEnabled = (enabled: boolean) => run({ enabled, greetingName: null, handoffNumber: null, urgentKeywords: null }, enabled ? "Saved. Your phone assistant is on." : "Saved. Your phone assistant is off.");
  async function saveDetails() {
    const words = parseKeywords(keywords);
    const found = checkSettingsInput({ greetingName: name, handoffNumber: handoff, keywords: words });
    setProblems(found);
    if (found.length > 0) return;
    const number = normalizePhone(handoff);
    const saved = await run({ enabled: null, greetingName: name.trim(), handoffNumber: number, urgentKeywords: words }, "Saved. Your details are updated.");
    if (saved) { dirtyRef.current = false; setName(name.trim()); setHandoff(number); setKeywords(words.join(", ")); }
  }
  const edited = () => { dirtyRef.current = true; };

  const header = (
    <div className="panel-title panel-title-row">
      <div className="panel-title"><Phone size={22} /><div><h1>My calls</h1><p className="subtle">What your phone assistant did for your business.</p></div></div>
      <a className="icon-btn" href="/client"><ArrowLeft size={16} /> Client portal</a>
    </div>
  );
  if (!gateway) {
    return <main className="nxq-page"><section className="portal-shell">{header}<div className="empty-state" role="status">The phone assistant is not switched on for your account yet.</div></section></main>;
  }
  const { settings, usage, calls } = state;
  const meter = usageView(usage);
  return (
    <main className="nxq-page">
      <section className="portal-shell receptionist-page">
        {header}
        <div className="notice-card" data-testid="receptionist-explainer">
          <strong>How it works</strong>
          <p>When a customer calls, the assistant says right away that it is an AI and that the call may be recorded or transcribed. It answers only from what you wrote in "My assistant", never gives prices
            or advice, and takes the caller's name, number and reason. If it is unsure, or the caller asks for a person, it passes the call to your number. You see every call below.</p>
        </div>
        {!loadFinished ? <div className="empty-state" role="status">Loading...</div> : null}
        {loadFinished && !loaded ? (
          <div className="auth-error" role="alert" data-testid="receptionist-load-error">
            Your calls could not be loaded right now. Please try again shortly.
            <div><button className="icon-btn" onClick={() => { setLoadFinished(false); void reload(); }} type="button">Try again</button></div>
          </div>
        ) : null}
        {loaded && refreshWarning ? <div className="notice-card warning" role="alert">The latest changes could not be loaded, so what you see may be out of date. <button className="icon-btn" onClick={() => void reload()} type="button">Try again</button></div> : null}
        <div aria-live="polite">{notice ? <div className="auth-success" role="status" data-testid="receptionist-notice">{notice}</div> : null}</div>
        {error ? <div className="auth-error" role="alert" data-testid="receptionist-error">{error}</div> : null}
        {loaded ? (
          <>
            <section className="panel panel-wide" aria-labelledby="receptionist-status-title">
              <h2 id="receptionist-status-title">Status</h2>
              <p data-testid="receptionist-status">{statusSentence(settings, usage)}</p>
              <label className="settings-card assistant-switch">
                <span>Turn the phone assistant on</span>
                <input checked={settings.enabled} disabled={busy || (!settings.enabled && !canTurnOn(settings))} onChange={(event) => void setEnabled(event.target.checked)} type="checkbox" />
              </label>
              <div className="usage-meter" data-testid="receptionist-usage">
                <progress aria-label="Minutes used this month" max={100} value={meter.percent} />
                <p className="subtle">{meter.label}. Calls this month: {usage.callsThisMonth}.</p>
              </div>
            </section>

            <section className="panel panel-wide" aria-labelledby="receptionist-details-title">
              <h2 id="receptionist-details-title">Your details</h2>
              <form onSubmit={(event) => { event.preventDefault(); void saveDetails(); }}>
                <fieldset className="assistant-fieldset" disabled={busy || !settings.exists}>
                  <label className="auth-label" htmlFor="receptionist-name">The business name the assistant says <small>(up to 80 characters)</small></label>
                  <input className="auth-input" id="receptionist-name" maxLength={80} onChange={(event) => { setName(event.target.value); edited(); }} value={name} />
                  <label className="auth-label" htmlFor="receptionist-handoff">The number to pass calls to <small>(a person who can pick up)</small></label>
                  <input autoComplete="tel" className="auth-input" id="receptionist-handoff" inputMode="tel" onChange={(event) => { setHandoff(event.target.value); edited(); }} placeholder="(555) 123-4567" value={handoff} />
                  <label className="auth-label" htmlFor="receptionist-keywords">Urgent words <small>(optional, separate with commas; the call is passed to a person right away)</small></label>
                  <input className="auth-input" id="receptionist-keywords" onChange={(event) => { setKeywords(event.target.value); edited(); }} placeholder="burst pipe, flooding" value={keywords} />
                  {problems.length > 0 ? <div className="auth-error" role="alert" data-testid="receptionist-problems"><ul>{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul></div> : null}
                  <button className="wide-btn" type="submit">{busy ? "Saving..." : "Save my details"}</button>
                </fieldset>
              </form>
              <h3>Hear the opening</h3>
              <p className="subtle">This only shows the words. It does not place a call.</p>
              <button className="icon-btn" onClick={() => setPreview(greetingPreview(name))} type="button">Show the opening</button>
              <div aria-live="polite">{preview ? <div className="notice-card" data-testid="receptionist-preview"><p>{preview}</p><p className="subtle">The first sentence about being an AI cannot be turned off.</p></div> : null}</div>
            </section>

            <section className="panel panel-wide" aria-labelledby="receptionist-calls-title">
              <h2 id="receptionist-calls-title">Recent calls</h2>
              {calls.length === 0 ? <div className="empty-state">No calls yet.</div> : (
                <ul className="assistant-list">
                  {calls.map((call) => (
                    <li className="settings-card" data-testid="receptionist-call" key={call.id}>
                      <strong>{outcomeLabel(call)}</strong> <span className="subtle">{call.startedAt ? new Date(call.startedAt).toLocaleString() : ""} {formatDuration(call.durationSeconds)}</span>
                      {call.summary ? <p>{call.summary}</p> : null}
                      {call.hasLead ? <p className="subtle">A message was added to your <a href="/client/business/leads">leads</a>.</p> : null}
                      {call.hasBookingRequest ? <p className="subtle">A booking request was added for you to answer.</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : null}
      </section>
    </main>
  );
}
