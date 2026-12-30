import { useEffect, useState } from "react";
import { PublicBooking } from "./PublicBooking";
import { publicBookingGateway } from "../lib/bookingConfig";
import { innerPath, shownPath, sitePlace } from "../lib/sitePlace";
import { checkoutPath } from "../lib/storeCheckout";
import { supabase } from "../lib/supabaseClient";
import { useSiteTicket } from "../lib/useSiteTicket";
import { siteLook } from "../lib/siteLook";

// The public "request an appointment" page at /book/<name>. No sign-in. The name comes from the address. While the one switch (src/lib/bookingConfig.ts) is null the page says the
// feature is not open yet. An address with no usable name shows a calm message instead of asking the database about nothing.
function slugFromPath(pathname: string) {
  const part = pathname.split("/")[2] || "";
  try { return decodeURIComponent(part); } catch { return ""; }
}

// On a client's own website (/book) the page wears that website's colors, lettering and corners. The logo already stands in the menu above it.
function pageGateway() {
  const website = sitePlace();
  return website && publicBookingGateway ? { ...publicBookingGateway, look: async () => siteLook(website) } : publicBookingGateway;
}

export function PublicBookingRoute() {
  const [gateway] = useState(pageGateway);
  const ticket = useSiteTicket();
  const shop = sitePlace()?.shop ?? "";
  // The ticket is finished on the shop's checkout, so it is only offered while that shop is really open. No answer means no offer; asking for a time works either way.
  const [shopOpen, setShopOpen] = useState(false);
  useEffect(() => {
    if (!ticket.on || !supabase) return;
    let alive = true;
    void supabase.rpc("get_public_store_status", { store_slug_value: shop }).then((answer) => { if (alive && !answer.error && (answer.data as { accepting?: unknown } | null)?.accepting === true) setShopOpen(true); });
    return () => { alive = false; };
  }, [ticket.on, shop]);
  const slug = slugFromPath(innerPath(window.location.pathname));
  if (!slug.trim()) return <main className="nxq-page"><section className="portal-shell"><h1>Appointment requests</h1><div className="empty-state" role="status">This booking link is not complete. If someone sent you this link, please contact them another way.</div></section></main>;
  return <PublicBooking slug={slug} gateway={gateway} ticket={ticket.on && shopOpen ? { times: ticket.ticket.times.length, checkout: checkoutPath(shop), shop: shownPath(`/store/${shop}`), add: ticket.add } : undefined} />;
}
