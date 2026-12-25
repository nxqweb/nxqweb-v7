// The top of the client portal home: a "Find anything" box and a "Needs you" list. Everything here only READS (the page list it already shows, and the count of new appointment requests);
// it confirms, sends and changes nothing. If the database cannot answer, the list simply stays empty and the search still works.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { commerceQuickLinks, portalQuickLinks, assistantQuickLink, bookingQuickLink, membersQuickLink, todayQuickLink, type QuickLinkItem } from "../lib/quickLinks";
import { searchPortal } from "../lib/portalSearch";
import { buildNeedsYou } from "../lib/needsYou";
import { readNeedsYouCounts, type NeedsYouCounts } from "../lib/needsYouReaders";
import { supabase } from "../lib/supabaseClient";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { ownerMembershipGateway } from "../lib/membershipConfig";
import { siteAssistantGateway } from "../lib/siteAssistantConfig";
import { showsProduct, unknownProducts, type MyProducts } from "../lib/myProducts";
import { readMyProducts } from "../lib/myProductsRead";

export function PortalFindBar() {
  const [products, setProducts] = useState<MyProducts>(unknownProducts);
  const [newRequests, setNewRequests] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [counts, setCounts] = useState<NeedsYouCounts>({ newLeads: null, newCustomerRequests: null, unpaidOrders: null });

  useEffect(() => {
    let live = true;
    void readMyProducts().then((next) => { if (live) setProducts(next); });
    return () => { live = false; };
  }, []);

  // Leads, customer requests and unpaid orders: three read-only counts. A failure or a missing product leaves that line off the list.
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void readNeedsYouCounts(supabase).then((next) => { if (live) setCounts(next); }, () => undefined);
    return () => { live = false; };
  }, []);

  const hasBooking = Boolean(ownerBookingGateway) && showsProduct(products, "booking");
  const hasMembers = Boolean(ownerMembershipGateway) && showsProduct(products, "membership");

  const hasStore = showsProduct(products, "commerce");

  useEffect(() => {
    if (!hasBooking || !ownerBookingGateway) return;
    let live = true;
    void ownerBookingGateway.load().then((setup) => { if (live) setNewRequests(setup.hasWorkspace ? setup.newRequests : 0); }, () => undefined);
    return () => { live = false; };
  }, [hasBooking]);

  const links = useMemo<QuickLinkItem[]>(() => [
    ...portalQuickLinks,
    ...(siteAssistantGateway ? [assistantQuickLink] : []),
    ...(hasBooking ? [bookingQuickLink, todayQuickLink] : []),
    ...(hasMembers ? [membersQuickLink] : []),
    ...(hasStore ? commerceQuickLinks : []),
  ], [hasBooking, hasMembers, hasStore]);

  const results = useMemo(() => searchPortal(query, links, 6), [query, links]);
  const needs = useMemo(() => buildNeedsYou({ newBookingRequests: newRequests, newLeads: counts.newLeads, newCustomerRequests: counts.newCustomerRequests, unpaidOrders: counts.unpaidOrders }), [newRequests, counts]);
  const typed = query.trim().length >= 2;

  return (
    <section className="panel panel-wide" aria-labelledby="portal-find-title" data-testid="portal-find-bar">
      <div className="panel-title"><Search size={20} aria-hidden /><h2 id="portal-find-title">Find anything</h2></div>
      <form role="search" onSubmit={(event) => { event.preventDefault(); if (results[0]) window.location.assign(results[0].link.href); }}>
        <label className="subtle" htmlFor="portal-find-input">Type what you want to do, like "change my hours", "billing" or "upload logo".</label>
        <input id="portal-find-input" type="search" autoComplete="off" maxLength={80} placeholder="Search your portal" value={query} onChange={(event) => setQuery(event.target.value)} />
      </form>
      <div aria-live="polite">
        {typed && results.length > 0 ? (
          <ul className="subtle" style={{ listStyle: "none", padding: 0, margin: "0.75rem 0 0", display: "grid", gap: "0.5rem" }}>
            {results.map(({ link }) => (
              <li key={link.href}><a className="icon-btn" href={link.href}><span><strong>{link.label}</strong> <small>{link.hint}</small></span></a></li>
            ))}
          </ul>
        ) : null}
        {typed && results.length === 0 ? <p className="subtle">Nothing matched. Try a simpler word, or use the cards below.</p> : null}
      </div>
      <h3 style={{ marginTop: "1.25rem" }}>Needs you</h3>
      {needs.length === 0 ? <p className="subtle" data-testid="needs-you-empty">Nothing is waiting for you right now.</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.5rem" }} data-testid="needs-you-list">
          {needs.map((item) => (
            <li key={item.id}><a className="icon-btn" href={item.href}><span><strong>{item.label}</strong> <small>{item.hint}</small></span></a></li>
          ))}
        </ul>
      )}
    </section>
  );
}
