// The "Find anything" box on the client portal home. It only reads which products the client has and searches the list of portal pages; it sends and changes nothing.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { commerceQuickLinks, portalLinks, teamQuickLink, todayQuickLink, type QuickLinkItem } from "../lib/quickLinks";
import { searchPortal } from "../lib/portalSearch";
import { ownerBookingGateway } from "../lib/bookingConfig";
import { ownerMembershipGateway } from "../lib/membershipConfig";
import { screenAttentionGateway } from "../lib/screenAttentionMapConfig";
import { siteAssistantGateway } from "../lib/siteAssistantConfig";
import { showsProduct, unknownProducts, type MyProducts } from "../lib/myProducts";
import { readMyProducts } from "../lib/myProductsRead";
import { readPortalHas, switchesOn } from "../lib/portalHas";
import { readKnownHas } from "../lib/portalStoreTab";
import { fitsClient, hasUntilKnown, tabForPath, tabsFor, type PortalHas } from "../lib/portalTabs";

export function PortalFindBar() {
  const [products, setProducts] = useState<MyProducts>(unknownProducts);
  const [has, setHas] = useState<PortalHas>(() => readKnownHas()?.has ?? hasUntilKnown);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let live = true;
    void readMyProducts().then((next) => { if (live) setProducts(next); });
    void readPortalHas("/client").then((next) => { if (live) setHas(next); }, () => undefined);
    return () => { live = false; };
  }, []);

  const hasBooking = Boolean(ownerBookingGateway) && showsProduct(products, "booking");
  const hasMembers = Boolean(ownerMembershipGateway) && showsProduct(products, "membership");
  const hasStore = showsProduct(products, "commerce");

  const links = useMemo<QuickLinkItem[]>(() => [
    ...portalLinks({ assistant: Boolean(siteAssistantGateway), attention: Boolean(screenAttentionGateway), booking: hasBooking, members: hasMembers }),
    ...(switchesOn.team ? [teamQuickLink] : []),
    ...(hasBooking ? [todayQuickLink] : []),
    ...(hasStore ? commerceQuickLinks : []),
  ].filter((link) => !["website", "shield"].includes(tabForPath(link.href) ?? "") || fitsClient(link.href, tabsFor(has, switchesOn))), [has, hasBooking, hasMembers, hasStore]);

  const results = useMemo(() => searchPortal(query, links, 6), [query, links]);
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
        {typed && results.length === 0 ? <p className="subtle">Nothing matched. Try a simpler word, or look through the tabs.</p> : null}
      </div>
    </section>
  );
}
