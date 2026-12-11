import { useEffect, useState } from "react";
import { ClientCommerceLocationStock } from "./ClientCommerceLocationStock";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { locationStockGateway } from "../lib/locationStockConfig";

// Connects "My places" to the database for /client/commerce/places. While the one switch (src/lib/locationStockConfig.ts) is null the page says it is not switched on and nothing is read.
export function ClientPlacesRoute() {
  const gateway = locationStockGateway;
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
  return <ClientCommerceLocationStock gateway={gateway} />;
}
