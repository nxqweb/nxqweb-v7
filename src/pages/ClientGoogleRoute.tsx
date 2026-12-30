import { useEffect, useState } from "react";
import { ClientGoogle } from "./ClientGoogle";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { businessFactsApi } from "../lib/businessFactsConfig";
import { readReturn } from "../lib/googleProfile";
import { googleProfileApi } from "../lib/googleProfileConfig";

// Google's answer is read once when this page opens and taken out of the address bar at once, so the one-time code is never bookmarked, shared or sent on as a referrer.
const returned = readReturn(window.location.search);
if (returned) window.history.replaceState(null, "", window.location.pathname);

// Connects "Google and local search" to the database for /client/google. While the switch (src/lib/businessFactsConfig.ts) is null the page says it is not open yet and reads nothing.
export function ClientGoogleRoute() {
  const api = businessFactsApi;
  const [ready, setReady] = useState(!api);
  useEffect(() => {
    if (!api) return;
    if (!isSupabaseConfigured || !supabase) { window.location.replace("/portal/login"); return; }
    let alive = true;
    void supabase.auth.getSession().then((result) => {
      if (!alive) return;
      if (!result.data.session) { window.location.replace("/portal/login"); return; }
      setReady(true);
    }).catch(() => { if (alive) window.location.replace("/portal/login"); });
    return () => { alive = false; };
  }, [api]);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientGoogle api={api} google={googleProfileApi} returned={returned} />;
}
