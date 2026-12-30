import { useEffect, useMemo, useRef, useState } from "react";
import { BrandLogo } from "./BrandLogo";
import { Activity, CalendarClock, CircleUserRound, Ellipsis, Globe, House, Phone, ShieldCheck, ShoppingBag, Target, Users, X, type LucideIcon } from "lucide-react";
import { assistantQuickLink, bookingQuickLink, commerceQuickLinks, membersQuickLink, portalQuickLinks, teamQuickLink, todayQuickLink } from "../lib/quickLinks";
import { ownerLinks } from "../lib/ownerLinks";
import { appConfig } from "../lib/appConfig";
import { readPortalHas, switchesOn } from "../lib/portalHas";
import { readKnownHas } from "../lib/portalStoreTab";
import { hasUntilKnown, pageGroups, phoneTabKeys, tabForPath, tabsFor, type PortalHas, type PortalPage, type PortalTabKey } from "../lib/portalTabs";

type Tab = { href: string; label: string; icon: LucideIcon; onPhone?: boolean };
type SheetLink = { href: string; label: string; hint: string };

const clientIcons: Record<PortalTabKey, LucideIcon> = { home: House, website: Globe, store: ShoppingBag, booking: CalendarClock, members: Users, receptionist: Phone, shield: ShieldCheck, account: CircleUserRound };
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

// The pages of the tab you are on, in one row under the tabs. On a phone the row slides sideways, so the current page is brought into view.
// Pages a client rarely opens (quiet) are one tap further, under "More pages", and still show here while you are on them.
export function TabPages({ label, pages, path, onMore }: { label: string; pages: Pick<PortalPage, "href" | "label" | "quiet">[]; path: string; onMore?: () => void }) {
  const row = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const box = row.current;
    const link = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (box && link) box.scrollLeft = link.offsetLeft - (box.clientWidth - link.offsetWidth) / 2;
  }, [pages]);
  return (
    <nav aria-label={`${label} pages`} className="portal-pages" data-testid="portal-pages" ref={row}>
      {pages.filter((page) => !onMore || !page.quiet || page.href === path).map((page) => <a aria-current={path === page.href ? "page" : undefined} className="portal-page" href={page.href} key={page.href}>{page.label}</a>)}
      {onMore && pages.some((page) => page.quiet) ? <button aria-haspopup="dialog" className="portal-page" onClick={onMore} type="button">More pages</button> : null}
    </nav>
  );
}

// One bar for every signed-in page: along the top on a computer, a tab bar along the bottom on a phone. A client gets one tab for each thing they have (src/lib/portalTabs.ts).
// "Guide me" and "Report a problem" place themselves in #portal-bar-actions, so they no longer float over the page.
export function PortalBar({ area }: { area: "client" | "owner" }) {
  const path = window.location.pathname.replace(/(.)\/+$/, "$1");
  const isClient = area === "client";
  const [has, setHas] = useState<PortalHas>(() => (isClient ? readKnownHas()?.has : null) ?? hasUntilKnown);
  const [open, setOpen] = useState(false);
  const sheetRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (!isClient) return;
    let live = true;
    void readPortalHas(path).then((next) => { if (live) setHas(next); }, () => undefined);
    return () => { live = false; };
  }, [isClient, path]);
  useEffect(() => { if (open && !sheetRef.current?.open) sheetRef.current?.showModal(); }, [open]);

  const clientTabs = useMemo(() => tabsFor(has, switchesOn), [has]);
  const hereKey = isClient ? tabForPath(path) : null;
  const phone = phoneTabKeys(clientTabs, hereKey);
  const tabs: Tab[] = isClient ? clientTabs.map((tab) => ({ href: tab.href, label: tab.label, icon: clientIcons[tab.key], onPhone: phone.includes(tab.key) })) : ownerTabs;
  const hereTab = clientTabs.find((tab) => tab.key === hereKey);
  const here = isClient ? hereTab?.href ?? "" : currentTab(tabs, path);
  const pages = isClient ? hereTab?.pages ?? [] : [];
  const shows = (key: PortalTabKey) => clientTabs.some((tab) => tab.key === key);
  const links: SheetLink[] = isClient ? [
    ...portalQuickLinks,
    ...(switchesOn.assistant ? [assistantQuickLink] : []),
    ...(switchesOn.team ? [teamQuickLink] : []),
    ...(shows("booking") ? [bookingQuickLink, todayQuickLink] : []),
    ...(shows("members") ? [membersQuickLink] : []),
    ...(shows("store") ? commerceQuickLinks.map((link) => (link.label === "Dashboard" ? { ...link, label: "Store dashboard" } : link)) : []),
  ] : ownerLinks;
  const groups = isClient ? pageGroups(links, clientTabs) : [{ label: "", links }];
  const restOnPhone = tabs.filter((tab) => tab.onPhone === false);

  return (
    <header className={isClient ? "portal-bar portal-bar-client" : "portal-bar"}>
      <div className="portal-bar-inner">
        <a className="portal-bar-brand" href={isClient ? "/client" : "/owner"}><span aria-hidden="true" className="brand-mark"><BrandLogo /></span>{appConfig.companyName}</a>
        <nav aria-label={isClient ? "Your tabs" : "Owner pages"} className="portal-tabs">
          {tabs.map(({ href, label, icon: Icon, onPhone }) => <a aria-current={here === href ? "page" : undefined} className={onPhone === false ? "portal-tab portal-tab-rest" : "portal-tab"} href={href} key={href}><Icon aria-hidden="true" />{label}</a>)}
          <button aria-haspopup="dialog" className="portal-tab" data-testid="portal-more-open" onClick={() => setOpen(true)} type="button"><Ellipsis aria-hidden="true" />More</button>
        </nav>
        <div className="portal-bar-actions" id="portal-bar-actions" />
      </div>
      {hereTab && pages.length > 1 ? <TabPages label={hereTab.label} onMore={() => setOpen(true)} pages={pages} path={path} /> : null}
      {open ? (
        <dialog aria-labelledby="portal-more-title" className="portal-more" onClose={() => setOpen(false)} ref={sheetRef}>
          <div className="portal-more-head"><h2 id="portal-more-title">All pages</h2><button aria-label="Close" className="icon-btn" onClick={() => sheetRef.current?.close()} type="button"><X aria-hidden="true" size={18} /></button></div>
          {restOnPhone.length ? <nav aria-label="More tabs" className="portal-more-tabs">{restOnPhone.map(({ href, label, icon: Icon }) => <a className="icon-btn" href={href} key={href}><Icon aria-hidden="true" size={18} />{label}</a>)}</nav> : null}
          {groups.map((group) => (
            <section key={group.label}>
              {group.label ? <h3 className="portal-more-group">{group.label}</h3> : null}
              <ul className="portal-more-list">
                {group.links.map(({ href, label, hint }) => <li key={href}><a aria-current={path === href ? "page" : undefined} href={href}>{label}<small>{hint}</small></a></li>)}
              </ul>
            </section>
          ))}
        </dialog>
      ) : null}
    </header>
  );
}
