import { useEffect, useRef, useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { BarChart3, Ellipsis, Globe, House, Activity, Settings, ShoppingBag, Target, X, type LucideIcon } from "lucide-react";
import { commerceQuickLinks, portalQuickLinks } from "../lib/quickLinks";
import { ownerLinks } from "../lib/ownerLinks";
import { appConfig } from "../lib/appConfig";
import { knowsStore, storeKnownEvent } from "../lib/portalStoreTab";

type Tab = { href: string; label: string; icon: LucideIcon };
type SheetLink = { href: string; label: string; hint: string };

const home: Tab = { href: "/client", label: "Home", icon: House };
const website: Tab = { href: "/client/business", label: "Website", icon: Globe };
const store: Tab = { href: "/client/commerce", label: "Store", icon: ShoppingBag };
const reports: Tab = { href: "/client/business/reports", label: "Reports", icon: BarChart3 };
const settings: Tab = { href: "/client/settings", label: "Settings", icon: Settings };
const ownerTabs: Tab[] = [
  { href: "/owner", label: "Home", icon: House },
  { href: "/owner/sales", label: "Sales", icon: Target },
  { href: "/owner/commerce", label: "Stores", icon: ShoppingBag },
  { href: "/owner/automation-health", label: "Health", icon: Activity },
];

// The longest matching address wins, so /client/business/reports lights up Reports and not Website. The two home pages only match themselves.
function currentTab(tabs: Tab[], path: string): string {
  return tabs
    .filter((tab) => path === tab.href || (tab.href.split("/").length > 2 && path.startsWith(`${tab.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href ?? "";
}

// One bar for every signed-in page: along the top on a computer, a tab bar along the bottom on a phone. "Guide me" and "Report a problem" place themselves in
// #portal-bar-actions, so they no longer float over the page.
export function PortalBar({ area }: { area: "client" | "owner" }) {
  const path = window.location.pathname.replace(/(.)\/+$/, "$1");
  const [hasStore, setHasStore] = useState(knowsStore);
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const update = () => setHasStore(knowsStore());
    window.addEventListener(storeKnownEvent, update);
    return () => window.removeEventListener(storeKnownEvent, update);
  }, []);
  useEffect(() => { if (open && !sheetRef.current?.open) sheetRef.current?.showModal(); }, [open]);

  const tabs = area === "owner" ? ownerTabs : [home, website, hasStore ? store : reports, settings];
  const links: SheetLink[] = area === "owner" ? ownerLinks : [...portalQuickLinks, ...(hasStore ? commerceQuickLinks.map((link) => (link.label === "Dashboard" ? { ...link, label: "Store dashboard" } : link)) : [])];
  const here = currentTab(tabs, path);

  return (
    <header className="portal-bar">
      <div className="portal-bar-inner">
        <a className="portal-bar-brand" href={area === "owner" ? "/owner" : "/client"}><span aria-hidden="true" className="brand-mark"><BrandLogo /></span>{appConfig.companyName}</a>
        <nav aria-label={area === "owner" ? "Owner pages" : "Portal pages"} className="portal-tabs">
          {tabs.map(({ href, label, icon: Icon }) => <a aria-current={here === href ? "page" : undefined} className="portal-tab" href={href} key={href}><Icon aria-hidden="true" />{label}</a>)}
          <button aria-haspopup="dialog" className="portal-tab" data-testid="portal-more-open" onClick={() => setOpen(true)} type="button"><Ellipsis aria-hidden="true" />More</button>
        </nav>
        <div className="portal-bar-actions" id="portal-bar-actions" />
      </div>
      {open ? (
        <dialog aria-labelledby="portal-more-title" className="portal-more" onClose={() => setOpen(false)} ref={sheetRef}>
          <div className="portal-more-head"><h2 id="portal-more-title">All pages</h2><button aria-label="Close" className="icon-btn" onClick={() => sheetRef.current?.close()} type="button"><X aria-hidden="true" size={18} /></button></div>
          <ul className="portal-more-list">
            {links.map(({ href, label, hint }) => <li key={href}><a aria-current={path === href ? "page" : undefined} href={href}>{label}<small>{hint}</small></a></li>)}
          </ul>
        </dialog>
      ) : null}
    </header>
  );
}
