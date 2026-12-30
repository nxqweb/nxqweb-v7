import { useEffect, useState } from "react";
import { isSupabaseConfigured, supabase } from "./supabaseClient";

// For a client page behind a switch: false while the sign-in is being checked, and a visitor who is not signed in goes to the login page. With the switch off nothing is read.
export function useClientSession(switchedOn: boolean): boolean {
  const [ready, setReady] = useState(!switchedOn);
  useEffect(() => {
    if (!switchedOn) return;
    if (!isSupabaseConfigured || !supabase) { window.location.replace("/portal/login"); return; }
    let alive = true;
    void supabase.auth.getSession().then((result) => {
      if (!alive) return;
      if (!result.data.session) { window.location.replace("/portal/login"); return; }
      setReady(true);
    }).catch(() => { if (alive) window.location.replace("/portal/login"); });
    return () => { alive = false; };
  }, [switchedOn]);
  return ready;
}
