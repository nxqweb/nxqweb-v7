import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { lookAttributes, lookStyle } from "../lib/bookingLook";
import { siteLook } from "../lib/siteLook";
import type { SiteParts } from "../lib/sitePlace";
import "../styles/booking-palettes.css";
import "../styles/website-around.css";

// The client's own website around their store and booking page: the same name, menu and colors, so moving between the website, the shop and booking feels like one site.
// Used only on the client's address (/shop and /book there). A shop with its own colors set by the owner keeps them; only the menu around it wears the website's look.
export function WebsiteAround({ place, children }: { place: SiteParts; children: ReactNode }) {
  const look = useMemo(() => siteLook(place), [place]);
  const root = useRef<HTMLDivElement>(null);
  // Phones show the color behind the page when it is pulled past its end.
  useEffect(() => {
    if (!root.current) return;
    const color = getComputedStyle(root.current).getPropertyValue("--bg");
    const behind = [document.documentElement, document.body];
    behind.forEach((element) => element.style.setProperty("background", color, "important"));
    return () => behind.forEach((element) => { element.style.removeProperty("background"); });
  }, [look]);
  const here = window.location.pathname.startsWith("/book") ? "/book" : "/shop";
  const parts = [...(place.shop ? [{ label: "Shop", href: "/shop" }] : []), ...(place.book ? [{ label: "Book", href: "/book" }] : [])];
  // Same order as on the website: Shop and Book stand before Contact.
  const contact = place.links.findIndex((link) => link.label === "Contact");
  const menu = contact < 0 ? [...place.links, ...parts] : [...place.links.slice(0, contact), ...parts, ...place.links.slice(contact)];
  return (
    <div className="website-around booking-look" {...lookAttributes(look)} ref={root} style={lookStyle(look)}>
      <header className="site-bar">
        <a className="site-brand" href="/" aria-label={`${place.name}, home page`}>
          {place.logo ? <img alt="" src={place.logo} onError={(event) => { event.currentTarget.hidden = true; }} /> : <span aria-hidden="true" className="site-mark">{place.name.charAt(0).toUpperCase()}</span>}
          {place.logo && !place.showName ? null : <span>{place.name}</span>}
        </a>
        <nav aria-label="Website menu">
          {menu.map((link) => <a aria-current={link.href === here ? "page" : undefined} href={link.href} key={link.href}>{link.label}</a>)}
        </nav>
      </header>
      {children}
      <footer className="site-foot"><nav aria-label="Legal links"><a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a><a href="/accessibility.html">Accessibility</a></nav></footer>
    </div>
  );
}
