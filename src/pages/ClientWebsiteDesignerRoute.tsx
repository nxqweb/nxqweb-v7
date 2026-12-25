import { useEffect, useMemo, useState } from "react";
import { ClientWebsiteDesigner } from "./ClientWebsiteDesigner";
import { brandPreviewUrl, siteBrandGateway } from "../lib/siteBrandConfig";
import { readSavedLogo } from "../lib/savedLook";
import { createSiteDesigner } from "../lib/siteDesigner";
import { siteDesignerOn } from "../lib/siteDesignerConfig";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

// Connects "Design my website" (/client/design) to the server. While the switch (src/lib/siteDesignerConfig.ts) is off the page says so and nothing is read.
const savedLogo = () => readSavedLogo(siteBrandGateway, brandPreviewUrl);

export function ClientWebsiteDesignerRoute() {
  const [ready, setReady] = useState(!siteDesignerOn);
  const designer = useMemo(() => (siteDesignerOn && supabase ? createSiteDesigner(supabase.functions) : null), []);
  useEffect(() => {
    if (!siteDesignerOn) return;
    if (!isSupabaseConfigured || !supabase) { window.location.replace("/portal/login"); return; }
    let alive = true;
    void supabase.auth.getSession().then((result) => {
      if (!alive) return;
      if (!result.data.session) { window.location.replace("/portal/login"); return; }
      setReady(true);
    }).catch(() => { if (alive) window.location.replace("/portal/login"); });
    return () => { alive = false; };
  }, []);
  if (!ready) return <main className="nxq-page"><section className="portal-shell"><div className="empty-state" role="status">Loading...</div></section></main>;
  return <ClientWebsiteDesigner db={supabase} designer={designer} logo={savedLogo} />;
}
