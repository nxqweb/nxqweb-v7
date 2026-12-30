import { useState } from "react";
import { MapPin } from "lucide-react";
import { placePerson, saveRules, type PlaceRules, type Places } from "../lib/places";
import { supabase } from "../lib/supabaseClient";

const kinds: { key: keyof PlaceRules; label: string }[] = [
  { key: "orders", label: "New orders and customer requests" }, { key: "bookings", label: "New appointment requests" }, { key: "leads", label: "New leads from the website" },
];

// Where new work goes, so nobody has to sort it by hand. Only for a business with more than one location.
export function TeamPlaces({ places, onSaved }: { places: Places; onSaved: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  async function save(work: () => Promise<{ ok: true } | { ok: false; message: string }>) {
    if (busy) return;
    setBusy(true); setNote(null);
    const answer = await work();
    if (answer.ok) await onSaved();
    setNote(answer.ok ? { ok: true, text: "Saved. It counts for everything new from now on." } : { ok: false, text: answer.message });
    setBusy(false);
  }
  if (!supabase) return null;
  const client = supabase;
  const options = <>{places.list.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}</>;
  return (
    <section className="panel panel-wide" data-testid="team-places">
      <div className="panel-title"><MapPin size={20} /><div><h2>Where new work goes</h2><p className="subtle">Pick a location, and everything new goes there by itself. Or decide each time: once somebody works at a certain location, every order, request, appointment and lead gets a location field. A message from a location's own page always goes to that location.</p></div></div>
      <div className="setup-form-grid">
        {kinds.map(({ key, label }) => <label key={key}><span>{label}</span><select className="auth-input" disabled={busy} onChange={(event) => { const next = { ...places.rules, [key]: event.target.value }; void save(() => saveRules(client, next)); }} value={places.list.some((place) => place.id === places.rules[key]) ? places.rules[key] : ""}><option value="">I decide each time</option>{options}</select></label>)}
      </div>
      {places.people.length ? <>
        <h3 className="staff-people-title">People customers can book</h3>
        <p className="subtle">An appointment with one of them goes to the location they work at.</p>
        <div className="setup-form-grid">{places.people.map((person) => <label key={person.id}><span>{person.name}</span><select className="auth-input" disabled={busy} onChange={(event) => { const next = event.target.value; void save(() => placePerson(client, person.id, next)); }} value={places.list.some((place) => place.id === person.placeId) ? person.placeId : ""}><option value="">No fixed location</option>{options}</select></label>)}</div>
      </> : null}
      {note ? <p className={note.ok ? "auth-success" : "auth-error"} role={note.ok ? "status" : "alert"}>{note.text}</p> : null}
    </section>
  );
}
