import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, Copy, ExternalLink, Info, MapPin, TriangleAlert } from "lucide-react";
import { GoogleConnect } from "../components/GoogleConnect";
import { checkFacts, checkSummary, copyBlocks, descriptionMax, emptyFacts, factsProblem, friendlyFactsError, hoursToWeek, maxPeriodsPerDay, weekProblem, weekToHours, type BusinessFacts, type BusinessFactsApi, type BusinessFactsState, type CheckItem, type Week } from "../lib/businessFacts";
import type { GoogleProfileApi, GoogleReturn } from "../lib/googleProfile";
import "../styles/google-local.css";

// "Google and local search": confirm your business details once, see what to fix, and copy them to Google. With a Google connection (its own switch) they can be sent instead of copied.
// Nothing on this page changes Google by itself: without the connection it is copy and paste, with it the client presses Send (or turns autopilot on).
const toneIcon: Record<CheckItem["tone"], typeof Info> = { good: CheckCircle2, fix: TriangleAlert, tip: Info };
const toneWord: Record<CheckItem["tone"], string> = { good: "Good", fix: "Fix", tip: "Tip" };
const days = [[1, "Monday"], [2, "Tuesday"], [3, "Wednesday"], [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [0, "Sunday"]] as const;
const emptyWeek: Week = [[], [], [], [], [], [], []];
type TextField = "name" | "phone" | "website" | "serviceArea" | "addressLine" | "city" | "region" | "postal" | "country";

export function ClientGoogle({ api, google = null, returned = null }: { api: BusinessFactsApi | null; google?: GoogleProfileApi | null; returned?: GoogleReturn | null }) {
  const [state, setState] = useState<BusinessFactsState | null>(null);
  const [draft, setDraft] = useState<BusinessFacts>(emptyFacts);
  const [week, setWeek] = useState<Week>(emptyWeek);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState("");
  const [savedCount, setSavedCount] = useState(0);
  const copiedTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.load().then((next) => { if (!alive) return; const start = next.saved ?? next.suggested; setState(next); setDraft(start); setWeek(hoursToWeek(start.hours)); },
      () => { if (alive) setError("Your business details could not be loaded right now. Please try again shortly."); });
    return () => { alive = false; window.clearTimeout(copiedTimer.current); };
  }, [api]);

  const saved = state?.saved ?? null;
  const checks = useMemo(() => (saved ? checkFacts(saved, state?.reviewUrl ?? "") : []), [saved, state?.reviewUrl]);
  const set = (change: Partial<BusinessFacts>) => { setDraft((now) => ({ ...now, ...change })); setNotice(""); };
  const setDay = (day: number, periods: Week[number]) => { setWeek((now) => now.map((row, index) => (index === day ? periods : row))); setNotice(""); };
  const field = (key: TextField, label: string, max: number, extra: { placeholder?: string; type?: string; autoComplete?: string } = {}) => (
    <div><label className="auth-label" htmlFor={`fact-${key}`}><span>{label}</span></label><input id={`fact-${key}`} className="auth-input" maxLength={max} value={draft[key]} onChange={(event) => set({ [key]: event.target.value })} {...extra} /></div>
  );

  async function save() {
    if (!api || busy) return;
    setError(""); setNotice("");
    const facts = { ...draft, hours: weekToHours(week) };
    const problem = factsProblem(facts) || weekProblem(week);
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      const next = await api.save(facts);
      setState(next); if (next.saved) { setDraft(next.saved); setWeek(hoursToWeek(next.saved.hours)); }
      setSavedCount((count) => count + 1); setNotice("Saved.");
    } catch (failure) { setError(friendlyFactsError(failure instanceof Error ? failure.message : "")); }
    setBusy(false);
  }
  async function copy(key: string, words: string) {
    try { await navigator.clipboard.writeText(words); setCopied(key); setError(""); window.clearTimeout(copiedTimer.current); copiedTimer.current = window.setTimeout(() => setCopied(""), 2500); }
    catch { setCopied(""); setError("Could not copy automatically. Select the text and copy it by hand."); }
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title panel-title-row">
        <div className="panel-title"><MapPin size={22} aria-hidden /><div><h1>Google and local search</h1><p className="subtle">Confirm your business details once. Then make Google show the same.</p></div></div>
        <div className="client-control-row"><a className="icon-btn" href="/client"><ArrowLeft size={16} aria-hidden /> Portal</a></div>
      </div>
      {!api ? <div className="empty-state" role="status" data-testid="google-unavailable">This feature is not open yet. Check back soon.</div> : null}
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {notice ? <div className="auth-success" role="status">{notice}</div> : null}
      {api && !state && !error ? <div className="empty-state" role="status">Loading...</div> : null}

      {api && state ? <div className="google-page">
        <section className="panel panel-wide" data-testid="facts-form">
          <h2>Your business details</h2>
          {!saved ? <p className="subtle">We filled in what we already know. Check it and press Save.</p> : null}
          <div className="google-fields">
            {field("name", "Business name, like on your sign", 100, { autoComplete: "organization" })}
            {field("phone", "Phone number", 30, { type: "tel", autoComplete: "tel" })}
            {field("website", "Website", 300, { type: "url", placeholder: "https://" })}
          </div>
          <label className="auth-label" htmlFor="fact-description"><span>What you do and who you help ({draft.description.length} of {descriptionMax})</span></label>
          <textarea id="fact-description" className="auth-input" rows={5} maxLength={descriptionMax} value={draft.description} onChange={(event) => set({ description: event.target.value })} />
          <fieldset className="google-choice"><legend>Where do you meet customers?</legend>
            <label className="google-check"><input type="radio" name="visit" checked={draft.customersVisit} onChange={() => set({ customersVisit: true })} /> <span>They come to my address</span></label>
            <label className="google-check"><input type="radio" name="visit" checked={!draft.customersVisit} onChange={() => set({ customersVisit: false })} /> <span>I go to them (your street address stays hidden)</span></label>
          </fieldset>
          <div className="google-fields">
            {draft.customersVisit ? field("addressLine", "Street address", 200, { autoComplete: "street-address" }) : field("serviceArea", "Area you serve", 160, { placeholder: "Example: Austin and Round Rock" })}
            {field("city", "City", 100, { autoComplete: "address-level2" })}
            {field("region", "State", 100, { autoComplete: "address-level1" })}
            {draft.customersVisit ? field("postal", "ZIP code", 20, { autoComplete: "postal-code" }) : null}
          </div>
          <h3>Opening hours</h3>
          <label className="google-check"><input type="checkbox" checked={draft.byAppointment} onChange={(event) => set({ byAppointment: event.target.checked })} /> <span>I only work by appointment</span></label>
          {!draft.byAppointment ? <div data-testid="facts-hours">{days.map(([day, label]) => (
            <div className="google-day" key={day}>
              <label className="google-check"><input type="checkbox" checked={week[day].length > 0} onChange={(event) => setDay(day, event.target.checked ? [{ start: "09:00", end: "17:00" }] : [])} /> <span>{label}</span></label>
              {week[day].length === 0 ? <span className="subtle">Closed</span> : <div>{week[day].map((period, index) => (
                <div className="google-period" key={index}>
                  <input className="auth-input" type="time" aria-label={`${label} opens${index ? ` (${index + 1})` : ""}`} value={period.start} onChange={(event) => setDay(day, week[day].map((row, at) => (at === index ? { ...row, start: event.target.value } : row)))} />
                  <span aria-hidden="true">to</span>
                  <input className="auth-input" type="time" aria-label={`${label} closes${index ? ` (${index + 1})` : ""}`} value={period.end} onChange={(event) => setDay(day, week[day].map((row, at) => (at === index ? { ...row, end: event.target.value } : row)))} />
                  {index > 0 ? <button className="icon-btn" type="button" onClick={() => setDay(day, week[day].filter((_, at) => at !== index))}>Remove</button>
                    : week[day].length < maxPeriodsPerDay ? <button className="icon-btn" type="button" onClick={() => setDay(day, [...week[day], { start: "18:00", end: "21:00" }])}>Add more hours</button> : null}
                </div>
              ))}</div>}
            </div>
          ))}<p className="subtle">Open past midnight? Just set the closing time, for example 6:00 PM to 2:00 AM.</p></div> : null}
          <button className="wide-btn" type="button" disabled={busy} onClick={() => void save()}>{busy ? "Saving..." : "Save my details"}</button>
        </section>

        {saved ? <>
          <section className="panel panel-wide" data-testid="facts-checks">
            <h2>Your check-up</h2>
            <p role="status">{checkSummary(checks)}</p>
            <ul className="google-checks">{checks.map((item) => { const Icon = toneIcon[item.tone]; return <li key={item.key} className={item.tone}><Icon size={18} aria-hidden /><div><strong>{item.title}</strong> <span className="google-tone">{toneWord[item.tone]}</span><p className="subtle">{item.detail}</p></div></li>; })}</ul>
          </section>
          <section className="panel panel-wide" data-testid="facts-copy">
            <h2>Put them on Google</h2>
            <p className="subtle">Open your Google profile, press Edit profile, and paste each one. No profile yet? You can make one there for free.</p>
            <a className="icon-btn" href="https://business.google.com/" target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden /> Open Google Business Profile</a>
            <ul className="google-copy">{copyBlocks(saved).map((block) => <li key={block.key}><div><strong>{block.label}</strong><p>{block.text}</p></div><button className="icon-btn" type="button" aria-label={`Copy ${block.label.toLowerCase()}`} onClick={() => void copy(block.key, block.text)}><Copy size={16} aria-hidden /> {copied === block.key ? "Copied" : "Copy"}</button></li>)}</ul>
          </section>
          {google ? <GoogleConnect api={google} returned={returned} savedCount={savedCount} /> : null}
        </> : null}
      </div> : null}
    </section></main>
  );
}
