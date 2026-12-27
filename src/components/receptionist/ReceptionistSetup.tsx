import { useEffect, useRef, useState } from "react";
import { checkSettingsInput, greetingPreview, normalizePhone, type ReceptionistGateway, type ReceptionistState } from "../../lib/receptionist";
import { daysOf, deviceZone, hoursOf, PURPOSES, readTopics, setupSummary, zoneChoices, type DayForm, type Purpose, type SetupInput } from "../../lib/receptionistSetup";
import { ConnectCalendar } from "./ConnectCalendar";
import { SavingWords } from "./SavingWords";
import { useSaving } from "./useSaving";

const STEPS = ["What it does", "Your hours", "What it says", "Your calendar", "Ready"] as const;

// Five short steps, each saved on its own, so somebody can stop halfway and come back. Nothing here turns the assistant on.
export function ReceptionistSetup({ gateway, state, onChanged, onClose }: { gateway: ReceptionistGateway; state: ReceptionistState; onChanged: () => Promise<boolean>; onClose: () => void }) {
  const s = state.settings;
  const [step, setStep] = useState(0);
  const [purposes, setPurposes] = useState<Purpose[]>(s.purposes);
  const [tellHours, setTellHours] = useState(s.openHours !== null || !s.setupDone);
  const [days, setDays] = useState<DayForm[]>(() => daysOf(s.openHours));
  const [zone, setZone] = useState(s.timeZone || deviceZone());
  const [passOnWhenClosed, setPassOn] = useState(s.passOnWhenClosed);
  const [name, setName] = useState(s.greetingName);
  const [handoff, setHandoff] = useState(s.handoffNumber);
  const [topics, setTopics] = useState(s.avoidTopics.join("\n"));
  const [problem, setProblem] = useState("");
  const { busy, notice, error, run } = useSaving();
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current) heading.current?.focus(); }, [step]);
  const go = (next: number) => { moved.current = true; setProblem(""); setStep(next); };

  function read(done: boolean): SetupInput | null {
    const hours = tellHours ? hoursOf(days) : { hours: null, problem: "" };
    const list = readTopics(topics);
    const wrong = hours.problem || list.problem;
    setProblem(wrong);
    return wrong ? null : { purposes, openHours: hours.hours, timeZone: zone, passOnWhenClosed, avoidTopics: list.topics, done };
  }
  async function next(done = false) {
    const input = read(done);
    if (!input) return;
    if (step === 2) {
      const wrong = checkSettingsInput({ greetingName: name, handoffNumber: handoff, keywords: s.urgentKeywords });
      if (wrong.length) { setProblem(wrong[0]); return; }
    }
    const ok = await run(async () => {
      const first = await gateway.saveSetup(input);
      return first.ok && step === 2 ? gateway.save({ enabled: null, greetingName: name.trim(), handoffNumber: normalizePhone(handoff), urgentKeywords: null }) : first;
    }, done ? "Your setup is done." : "Saved.");
    if (!ok) return;
    await onChanged();
    if (done) onClose(); else go(step + 1);
  }
  const setDay = (d: number, change: Partial<DayForm>) => setDays((old) => old.map((day) => (day.d === d ? { ...day, ...change } : day)));
  const list = readTopics(topics).topics;
  return (
    <>
      <section className="panel panel-wide" aria-labelledby="receptionist-setup-title" data-testid="receptionist-setup">
        <p className="subtle">Step {step + 1} of {STEPS.length}</p>
        <h2 id="receptionist-setup-title" ref={heading} tabIndex={-1}>{STEPS[step]}</h2>
        <SavingWords error={error} notice={notice} />
        {!s.exists ? <div className="notice-card">Your Terium team has to add the phone assistant to your account first. You can look around, but nothing can be saved yet.</div> : null}

        {step === 0 ? (
          <fieldset className="receptionist-picks">
            <legend>What should your phone assistant do? It always takes messages.</legend>
            {PURPOSES.map(({ key, label, help }) => (
              <label className="settings-card" key={key}><input checked={purposes.includes(key)} onChange={(event) => setPurposes(event.target.checked ? [...purposes, key] : purposes.filter((item) => item !== key))} type="checkbox" /><span><b>{label}</b><small>{help}</small></span></label>
            ))}
          </fieldset>
        ) : null}

        {step === 1 ? (
          <>
            <label className="settings-card"><span>Tell callers when you are open</span><input checked={tellHours} onChange={(event) => setTellHours(event.target.checked)} type="checkbox" /></label>
            {tellHours ? (
              <>
                <ul className="receptionist-hours">
                  {days.map((day) => (
                    <li key={day.d}>
                      <label className="receptionist-day-switch"><input checked={day.open} onChange={(event) => setDay(day.d, { open: event.target.checked })} type="checkbox" /> {day.label}</label>
                      {day.open ? (
                        <div className="receptionist-day-times">
                          <span><input aria-label={`${day.label} opens`} className="auth-input" onChange={(event) => setDay(day.d, { from: event.target.value })} type="time" value={day.from} /> to <input aria-label={`${day.label} closes`} className="auth-input" onChange={(event) => setDay(day.d, { to: event.target.value })} type="time" value={day.to} /></span>
                          {day.from2 || day.to2
                            ? <span>and <input aria-label={`${day.label} opens again`} className="auth-input" onChange={(event) => setDay(day.d, { from2: event.target.value })} type="time" value={day.from2} /> to <input aria-label={`${day.label} closes for the day`} className="auth-input" onChange={(event) => setDay(day.d, { to2: event.target.value })} type="time" value={day.to2} /> <button className="icon-btn" onClick={() => setDay(day.d, { from2: "", to2: "" })} type="button">No break</button></span>
                            : <button aria-label={`Add a break on ${day.label}`} className="icon-btn" onClick={() => setDay(day.d, day.to > "13:00" ? { from2: "13:00", to2: day.to, to: "12:00" } : { from2: day.to, to2: "17:00" })} type="button">Add a break</button>}
                        </div>
                      ) : <span className="subtle">Closed</span>}
                    </li>
                  ))}
                </ul>
                <label className="auth-label" htmlFor="setup-zone">Your time zone</label>
                <select className="auth-input" id="setup-zone" onChange={(event) => setZone(event.target.value)} value={zone}>{zoneChoices(zone).map((item) => <option key={item} value={item}>{item.replace(/_/g, " ")}</option>)}</select>
                <label className="settings-card"><span>Ring a person even when you are closed</span><input checked={passOnWhenClosed} onChange={(event) => setPassOn(event.target.checked)} type="checkbox" /></label>
              </>
            ) : null}
          </>
        ) : null}

        {step === 2 ? (
          <>
            <label className="auth-label" htmlFor="setup-name">The business name it says <small>(up to 80 characters)</small></label>
            <input className="auth-input" id="setup-name" maxLength={80} onChange={(event) => setName(event.target.value)} value={name} />
            <div className="notice-card" data-testid="setup-opening"><p>Callers hear: "{greetingPreview(name)}"</p></div>
            {purposes.includes("questions") ? <p>It answers from your website and from the questions and answers you wrote in <a href="/client/assistant">My assistant</a>. Nothing else.</p> : null}
            <label className="auth-label" htmlFor="setup-topics">What should it not talk about? <small>(optional, one per line)</small></label>
            <textarea className="auth-input" id="setup-topics" onChange={(event) => setTopics(event.target.value)} placeholder={"Staff names\nOngoing complaints"} rows={3} value={topics} />
            <label className="auth-label" htmlFor="setup-handoff">Who should it ring when a caller needs a person? <small>(optional, not the number customers dial)</small></label>
            <input autoComplete="tel" className="auth-input" id="setup-handoff" inputMode="tel" onChange={(event) => setHandoff(event.target.value)} placeholder="(555) 987-6543" value={handoff} />
          </>
        ) : null}

        {step === 3 ? <p>You already have a calendar here, with nothing to set up. {purposes.includes("bookings") ? "Wishes from callers land on it, and you confirm them." : "You can block times and add events on it."}</p> : null}

        {step === 4 ? (
          <>
            <p>This is what callers get:</p>
            <ul data-testid="setup-summary">{setupSummary({ purposes, openHours: tellHours ? hoursOf(days).hours : null, passOnWhenClosed, avoidTopics: list }, normalizePhone(handoff)).map((line) => <li key={line}>{line}</li>)}</ul>
            <p className="subtle">Finishing does not turn it on. You do that yourself, under Usage and settings.</p>
          </>
        ) : null}

        {problem ? <div className="auth-error" role="alert" data-testid="setup-problem">{problem}</div> : null}
        <div className="receptionist-call-actions">
          <button className="wide-btn" disabled={busy || !s.exists} onClick={() => void next(step === STEPS.length - 1)} type="button">{busy ? "Saving..." : step === STEPS.length - 1 ? "Finish" : "Save and go on"}</button>
          {step > 0 ? <button className="icon-btn" onClick={() => go(step - 1)} type="button">Back</button> : null}
          <button className="icon-btn" onClick={onClose} type="button">Later</button>
        </div>
      </section>
      {step === 3 && gateway.calendars ? <ConnectCalendar connector={gateway.calendars} timeZone={zone} /> : null}
    </>
  );
}
