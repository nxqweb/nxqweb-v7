// "Needs you" on the client portal home: new leads, requests, appointments and unpaid orders, each with one link. It only READS and shows nothing at all when nothing waits;
// it confirms, sends and changes nothing. If the database cannot answer, that line simply stays off the list.
import { useEffect, useMemo, useState } from "react";
import { BellRing, ChevronRight } from "lucide-react";
import { buildNeedsYou } from "../lib/needsYou";
import { readNeedsYouCounts, type NeedsYouCounts } from "../lib/needsYouReaders";
import { supabase } from "../lib/supabaseClient";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { showsProduct } from "../lib/myProducts";
import { readMyProducts } from "../lib/myProductsRead";

export function PortalNeedsYou() {
  const [hasBooking, setHasBooking] = useState(false);
  const [newRequests, setNewRequests] = useState<number | null>(null);
  const [counts, setCounts] = useState<NeedsYouCounts>({ newLeads: null, newCustomerRequests: null, unpaidOrders: null });

  useEffect(() => {
    let live = true;
    void readMyProducts().then((products) => { if (live) setHasBooking(Boolean(ownerBookingGateway) && showsProduct(products, "booking")); }, () => undefined);
    return () => { live = false; };
  }, []);

  // Leads, customer requests and unpaid orders: three read-only counts. A failure or a missing product leaves that line off the list.
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void readNeedsYouCounts(supabase).then((next) => { if (live) setCounts(next); }, () => undefined);
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!hasBooking || !ownerBookingGateway) return;
    let live = true;
    void ownerBookingGateway.load().then((setup) => { if (live) setNewRequests(setup.hasWorkspace ? setup.newRequests : 0); }, () => undefined);
    return () => { live = false; };
  }, [hasBooking]);

  const needs = useMemo(() => buildNeedsYou({ newBookingRequests: newRequests, newLeads: counts.newLeads, newCustomerRequests: counts.newCustomerRequests, unpaidOrders: counts.unpaidOrders }), [newRequests, counts]);
  if (needs.length === 0) return null;

  return (
    <section aria-labelledby="needs-you-title" className="panel panel-wide">
      <div className="panel-title"><BellRing aria-hidden size={20} /><h2 id="needs-you-title">Needs you</h2></div>
      <ul className="home-list" data-testid="needs-you-list">
        {needs.map((item) => (
          <li key={item.id}><a href={item.href}><span><strong>{item.label}</strong><small>{item.hint}</small></span><ChevronRight aria-hidden size={18} /></a></li>
        ))}
      </ul>
    </section>
  );
}
