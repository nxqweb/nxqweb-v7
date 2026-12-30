import { useState } from "react";
import { MAX_DETAIL_TEXT } from "../../supabase/functions/_shared/service-pages.mjs";
import { hoursToWeek, weekProblem, weekToHours, type Week } from "../lib/businessFacts";
import type { LocationPage } from "../lib/ownPageWords";
import { saveLocationPage } from "../lib/ownPageWordsCalls";
import { locationNote, savedNote, type LocationVerdict } from "../lib/pageWordsNote";
import { OpeningHoursFields } from "./OpeningHoursFields";

// What one location's page on the website is made of (draft 75). Only what is filled in here is shown there.
export function LocationPageForm({ location, live, why, onSaved }: { location: LocationPage; live: boolean; why: LocationVerdict; onSaved: (next: { live: boolean; locations: LocationPage[] }) => void }) {
  const saved = location.structured_data.page;
  const [phone, setPhone] = useState(location.phone);
  const [street, setStreet] = useState(location.address_line1);
  const [visit, setVisit] = useState(saved.customers_visit);
  const [appointment, setAppointment] = useState(saved.by_appointment);
  const [words, setWords] = useState(saved.words);
  const [week, setWeek] = useState<Week>(() => hoursToWeek(saved.hours));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const id = `place-${location.id}`;

  async function save() {
    if (busy) return;
    setNotice("");
    const problem = appointment ? "" : weekProblem(week);
    if (problem || (visit && !street.trim())) { setError(problem || "Enter the street address customers can visit."); return; }
    setBusy(true); setError("");
    const result = await saveLocationPage({ ...location, phone, address_line1: street, structured_data: { page: { words, hours: appointment ? [] : weekToHours(week), by_appointment: appointment, customers_visit: visit } } });
    setBusy(false);
    if (result.next) { onSaved(result.next); setNotice(savedNote(live, new Date().toISOString())); } else setError(result.problem);
  }
  return (
    <div data-testid="location-page">
      <p className="subtle">{locationNote(why)}</p>
      <details>
        <summary>Edit what the page says</summary>
        <label className="auth-label" htmlFor={`${id}-phone`}>Phone number of this location</label>
        <input autoComplete="tel" className="auth-input" id={`${id}-phone`} maxLength={30} onChange={(event) => setPhone(event.target.value)} type="tel" value={phone} />
        <label className="google-check"><input checked={visit} onChange={(event) => setVisit(event.target.checked)} type="checkbox" /> <span>Customers can visit this location</span></label>
        {visit ? <><label className="auth-label" htmlFor={`${id}-street`}>Street address</label><input autoComplete="street-address" className="auth-input" id={`${id}-street`} maxLength={200} onChange={(event) => setStreet(event.target.value)} value={street} /></> : <p className="subtle">A street address is never shown while this is off.</p>}
        <label className="google-check"><input checked={appointment} onChange={(event) => setAppointment(event.target.checked)} type="checkbox" /> <span>Only by appointment</span></label>
        {!appointment ? <OpeningHoursFields onDay={(day, periods) => setWeek((now) => now.map((row, index) => (index === day ? periods : row)))} week={week} /> : null}
        <label className="auth-label" htmlFor={`${id}-words`}>What is special about this location</label>
        <textarea id={`${id}-words`} maxLength={MAX_DETAIL_TEXT} onChange={(event) => setWords(event.target.value)} placeholder="Example: Our workshop is behind the hardware store, with parking at the door. Marco has run this team since 2014 and does most of the roof inspections himself." rows={5} value={words} />
        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        <button className="wide-btn" disabled={busy} onClick={() => void save()} type="button">{busy ? "Saving..." : "Save this location"}</button>
      </details>
      {notice ? <div className="auth-success" role="status">{notice}</div> : null}
    </div>
  );
}
