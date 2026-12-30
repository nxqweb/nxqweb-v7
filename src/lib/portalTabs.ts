// The tabs of the client portal: one for each thing a client has (website, store, booking, ...), like tabs in a browser, plus Home and Account.
// Plain data and rules, no React, so a test can check them. Every /client page in App.tsx belongs to exactly one tab: a new page is added to `pages` (or `alsoHere`) below,
// scripts/test-portal-tabs.mjs fails until it is.
import type { MyProducts } from "./myProducts";

export type PortalTabKey = "home" | "website" | "store" | "booking" | "members" | "receptionist" | "shield" | "account";
// `needs`: the page exists only while that switch is on (see switchesOn in portalHas.ts).
export type PortalSwitch = "designer" | "assistant" | "attention" | "google" | "bookingLive" | "membersLive" | "receptionistLive" | "summaryLive" | "team" | "formGuard";
export type PortalPage = { href: string; label: string; needs?: PortalSwitch; quiet?: boolean };
export type PortalTab = { key: PortalTabKey; href: string; label: string; pages: PortalPage[]; alsoHere?: string[] };

export const portalTabs: PortalTab[] = [
  { key: "home", href: "/client", label: "Home", pages: [] },
  { key: "website", href: "/client/business", label: "Website", pages: [
    { href: "/client/business", label: "Overview" },
    { href: "/client/design", label: "Design", needs: "designer" },
    { href: "/client/business/leads", label: "Leads" },
    { href: "/client/business/changes", label: "Changes" },
    { href: "/client/business/reports", label: "Reports", quiet: true },
    { href: "/client/business/analytics", label: "Analytics" },
    { href: "/client/business/seo", label: "SEO" },
    { href: "/client/business/funnel", label: "Lead funnel", quiet: true },
    { href: "/client/domain", label: "Domain" },
    { href: "/client/assistant", label: "My assistant", needs: "assistant", quiet: true },
    { href: "/client/reviews", label: "Reviews" },
    { href: "/client/google", label: "Google", needs: "google" },
    { href: "/client/files", label: "Files" },
    { href: "/client/business/locations", label: "Locations", quiet: true },
    { href: "/client/attention", label: "Attention map", needs: "attention", quiet: true },
    { href: "/client/health", label: "Health", quiet: true },
    { href: "/client/journey", label: "Journey", quiet: true },
    { href: "/client/history", label: "What we did", quiet: true },
  ] },
  // The store pages bring their own menu (CommerceNav), so the bar does not repeat it.
  { key: "store", href: "/client/commerce", label: "Store", pages: [], alsoHere: ["/client/commerce/"] },
  { key: "booking", href: "/client/booking", label: "Booking", pages: [
    { href: "/client/booking", label: "Requests and setup" },
    { href: "/client/today", label: "Today" },
  ] },
  { key: "members", href: "/client/members", label: "Members", pages: [] },
  { key: "receptionist", href: "/client/receptionist", label: "Receptionist", pages: [] },
  { key: "shield", href: "/client/shield", label: "Shield", pages: [] },
  { key: "account", href: "/client/account", label: "Account", pages: [
    { href: "/client/account", label: "Overview" },
    { href: "/client/summary", label: "Summary", needs: "summaryLive" },
    { href: "/client/billing", label: "Billing" },
    { href: "/client/team", label: "Team", needs: "team" },
    { href: "/client/settings", label: "Settings" },
    { href: "/client/notifications", label: "Notifications" },
    { href: "/client/security-privacy", label: "Security and privacy" },
    { href: "/client/rewards", label: "Rewards" },
    { href: "/client/help", label: "Help" },
  ] },
];

export type PortalHas = { website: boolean; store: boolean; booking: boolean; members: boolean; receptionist: boolean };

// Until the database has answered: Home, Website and Account, which is what every client had before. Nobody is sent to a product they may not have.
export const hasUntilKnown: PortalHas = { website: true, store: false, booking: false, members: false, receptionist: false };

// Products whose result is a website of the client's own. A store (commerce) or booking page is not one: those clients get a Website tab only once a website is live.
const websiteProducts = ["business", "menu", "property", "multi-location", "enterprise-systems"];

// Turns the list of what is on the account into tabs. A paused product keeps its tab, because its page explains the pause. Null: the database could not say, so nothing changes.
export function whatClientHas(products: MyProducts, facts: { liveWebsite: boolean; receptionist: boolean }): PortalHas | null {
  if (!products.known) return null;
  const on = (product: string) => products.items.some((item) => item.product === product && item.status !== "cancelled");
  return {
    website: websiteProducts.some(on) || facts.liveWebsite || products.items.length === 0,
    store: on("commerce"),
    booking: on("booking"),
    members: on("membership"),
    receptionist: facts.receptionist,
  };
}

export function tabsFor(has: PortalHas, switches: Partial<Record<PortalSwitch, boolean>> = {}): PortalTab[] {
  const show: Record<PortalTabKey, boolean> = {
    home: true, website: has.website, store: has.store,
    booking: has.booking && switches.bookingLive === true,
    members: has.members && switches.membersLive === true,
    receptionist: has.receptionist && switches.receptionistLive === true,
    shield: has.website || (switches.formGuard === true && (has.store || has.booking)), // until the form guard is on, Shield only watches a website
    account: true,
  };
  return portalTabs.filter((tab) => show[tab.key]).map((tab) => ({ ...tab, pages: tab.pages.filter((page) => !page.needs || switches[page.needs] === true) }));
}

// Pages of the Website tab that also help a client who has no website of ours: sending files, and asking for reviews.
const goodForEverybody = ["/client/files", "/client/reviews"];

// Does this page belong to something the client has? "All pages" and "Find anything" leave out the rest, so a store client is not sent to pages about a website they never bought.
// Every page still opens by its own address.
export function fitsClient(href: string, tabs: PortalTab[]): boolean {
  const key = tabForPath(href);
  return key === null || goodForEverybody.includes(href) || tabs.some((tab) => tab.key === key);
}

// "All pages", one group per tab in the order of the tabs. What belongs to no shown tab comes last.
export function pageGroups<T extends { href: string }>(links: T[], tabs: PortalTab[]): { label: string; links: T[] }[] {
  const mine = links.filter((link) => fitsClient(link.href, tabs));
  const groups = tabs.map((tab) => ({ label: tab.label, links: mine.filter((link) => tabForPath(link.href) === tab.key) }));
  const rest = mine.filter((link) => !groups.some((group) => group.links.includes(link)));
  return [...groups, { label: "Also for you", links: rest }].filter((group) => group.links.length > 0);
}

export function tabForPath(path: string): PortalTabKey | null {
  const clean = path.replace(/(.)\/+$/, "$1");
  const tab = portalTabs.find(({ href, pages, alsoHere }) => href === clean || pages.some((page) => page.href === clean) || alsoHere?.some((start) => clean.startsWith(start)));
  return tab?.key ?? null;
}

// A phone has room for four tabs and More. The tab you are on always has a place; the rest stay one tap away, at the top of More.
export function phoneTabKeys(tabs: PortalTab[], here: PortalTabKey | null, room = 4): PortalTabKey[] {
  const keys = tabs.map((tab) => tab.key);
  if (keys.length <= room) return keys;
  const shown = keys.slice(0, room);
  if (here && keys.includes(here) && !shown.includes(here)) shown[room - 1] = here;
  return shown;
}
