import { useState } from "react";
import { MapPin } from "lucide-react";
import { moveToPlace, placeName, type PlacedWork } from "../lib/places";
import { mayChange, staffNow, type StaffArea } from "../lib/staffAccess";
import { supabase } from "../lib/supabaseClient";
import { usePlaces } from "../lib/usePlaces";
import "../styles/staff.css";

const area: Record<PlacedWork, StaffArea> = { order: "orders", request: "orders", booking: "bookings", lead: "leads" };

// The location one order, request, appointment or lead belongs to. Shows nothing until the business uses locations. Somebody who works at certain locations only reads it: giving work away is up to the whole business.
export function PlacePick({ what, id, place, about }: { what: PlacedWork; id: string; place: string | null | undefined; about: string }) {
  const { list, inUse } = usePlaces();
  const [moved, setMoved] = useState<{ id: string; from: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!inUse || !list.length || place === undefined) return null;
  // What was just picked counts until the page reads the list again and brings something newer.
  const here = moved?.id === id && moved.from === (place ?? "") ? moved.to : place ?? "";
  const access = staffNow();
  if ((access && !access.everywhere) || !mayChange(area[what])) return access && !access.everywhere && list.length < 2 ? null : <p className="subtle place-pick"><MapPin aria-hidden="true" size={15} /> {placeName(list, here)}</p>;

  async function pick(next: string) {
    if (!supabase || busy || next === here) return;
    setBusy(true); setError("");
    const answer = await moveToPlace(supabase, what, id, next);
    if (answer.ok) setMoved({ id, from: place ?? "", to: next }); else setError(answer.message);
    setBusy(false);
  }
  return (
    <div className="place-pick" data-testid="place-pick">
      <div className="place-row"><MapPin aria-hidden="true" size={15} /> <span>Location</span>
        <select aria-label={`Location for ${about}`} className="auth-input" disabled={busy} onChange={(event) => void pick(event.target.value)} value={here}>
          <option value="">Whole business</option>
          {here && !list.some((item) => item.id === here) ? <option value={here}>{placeName(list, here)}</option> : null}
          {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      {error ? <span className="auth-error" role="alert">{error}</span> : null}
    </div>
  );
}
