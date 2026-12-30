import type { Place } from "../lib/places";

// Where a person works: everywhere, or at one or more locations. Used for a new person and for somebody already on the team.
export function PlaceChecks({ list, name, picked, onPick }: { list: Place[]; name: string; picked: string[] | null; onPick: (next: string[] | null) => void }) {
  return (
    <fieldset className="staff-roles" data-testid="place-checks">
      <legend className="auth-label">Where do they work?</legend>
      <label className="staff-role"><input checked={picked === null} name={name} onChange={() => onPick(null)} type="radio" /><span><strong>The whole business</strong><small className="subtle">Everything their role allows, at every location</small></span></label>
      <label className="staff-role"><input checked={picked !== null} name={name} onChange={() => onPick([])} type="radio" /><span><strong>Only at certain locations</strong><small className="subtle">Only orders, requests, appointments and leads of those locations. They can look at products, but not change them, and see no reports</small></span></label>
      {picked ? <div className="place-list">{list.map((place) => <label key={place.id}><input checked={picked.includes(place.id)} onChange={(event) => onPick(event.target.checked ? [...picked, place.id] : picked.filter((id) => id !== place.id))} type="checkbox" /> {place.name}</label>)}</div> : null}
    </fieldset>
  );
}
