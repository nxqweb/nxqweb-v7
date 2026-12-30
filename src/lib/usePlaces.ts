import { useEffect, useState } from "react";
import { noPlaces, readPlaces, type Places } from "./places";
import { staffNow } from "./staffAccess";
import { staffLoginsOn } from "./staffConfig";
import { supabase } from "./supabaseClient";

// Asked once per page, however many orders are on it. Not asked at all while staff logins are off: locations only matter for people on a team.
let asked: Promise<Places> | null = null;
/** The business's locations. A staff member's come with their access, so nothing is asked for them. */
export function usePlaces(): Places {
  const [places, setPlaces] = useState<Places>(() => { const access = staffNow(); return access ? { ...noPlaces, list: access.places, inUse: access.placesInUse } : noPlaces; });
  useEffect(() => {
    if (!staffLoginsOn || !supabase || staffNow()) return;
    let alive = true;
    asked ??= readPlaces(supabase);
    void asked.then((found) => { if (alive) setPlaces(found); });
    return () => { alive = false; };
  }, []);
  return places;
}
