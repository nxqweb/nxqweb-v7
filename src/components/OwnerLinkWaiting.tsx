import { useEffect, useState } from "react";
import { HardHat } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { createLinkApi } from "../lib/webLinkApi";
import { webLinkOn } from "../lib/webLinkConfig";

// On the owner's first page: companies that wait for a price, a payment check or an end in Web Link. Nothing at all while nobody waits, or while Web Link is off.
export function OwnerLinkWaiting() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!webLinkOn || !supabase) return;
    let here = true;
    void createLinkApi(supabase).ownerWaiting().then((found) => { if (here && found.ok) setCount(found.value); });
    return () => { here = false; };
  }, []);
  if (!count) return null;
  return <p className="notice-card" data-testid="owner-link-waiting"><HardHat aria-hidden="true" size={18} style={{ verticalAlign: "-3px" }} /> {count === 1 ? "One company waits" : `${count} companies wait`} for you in <a href="/owner/web-link">Web Link</a>.</p>;
}
