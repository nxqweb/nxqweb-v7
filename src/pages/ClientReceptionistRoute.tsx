import { useEffect, useState } from "react";
import { ClientReceptionist } from "./ClientReceptionist";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { receptionistGateway } from "../lib/receptionistConfig";

// Connects the "My calls" page to the database for /client/receptionist. While the one switch (src/lib/receptionistConfig.ts) is null the page shows its own "not switched on"
// message and nothing is read. Once it is on, a visitor who is not signed in goes to the login page, like the other client pages.
export function ClientReceptionistRoute() {
  const gateway = receptionistGateway;
  const [ready, setReady] = useState(!gateway);
  useEffect(() => {
    if (!gateway) return;
    if (!isSupabaseConfigured || !supabase) { window.location.replace("/portal/login"); return; }
    let alive = true;
    void supabase.auth.getSession().then((result) => {
      if (!alive) return;
      if (!result.data.session) { window.location.replace("/portal/login"); return; }
      setReady(true);
    }).catch(() => { if (alive) window.location.replace("/portal/login"); });
    return () => { alive = false; };
  }, [gateway]);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientReceptionist gateway={gateway} />;
}
