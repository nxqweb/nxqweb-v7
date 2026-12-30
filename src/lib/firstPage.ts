// Every page is its own small file. Without help the browser finds out which one it needs only after the whole app has arrived, and shows "Loading" in between.
// main.tsx asks here for the page in the address at the same moment as the app itself, so both arrive together and the page is the first thing drawn.
// A page that is not listed still works: the app loads it a moment later, with the loading message. scripts/test-first-page.mjs checks the list against App.tsx.
type Pages = Record<string, unknown>;
const portalParts = () => import("../components/portalParts");
const ownerParts = () => import("../components/ownerParts");
const infoPage = () => import("../pages/PublicInfoPage");
const websiteAround = () => import("../components/WebsiteAround"); // /shop and /book exist only on a client's own website (lib/sitePlace.ts)
const bookingPage = () => import("../pages/PublicBookingRoute");
const store = () => import("../pages/PublicCommerceStorefront");

const firstPages: [RegExp, (() => Promise<Pages>)[]][] = [
  [/^\/$/, [() => import("../pages/PublicHome")]],
  [/^\/plans$/, [() => import("../pages/PublicPlans")]],
  [/^\/examples$/, [() => import("../pages/PublicExamples")]],
  [/^\/why$/, [() => import("../pages/PublicWhy")]],
  [/^\/website-check$/, [() => import("../pages/WebsiteCheck")]],
  [/^\/web-link$/, [() => import("../pages/PublicWebLink")]],
  [/^\/link(\/|$)/, [() => import("../pages/WebLink")]],
  [/^\/(about|contact|privacy|terms)$/, [infoPage]],
  [/^\/portal$/, [() => import("../pages/PortalLanding")]],
  [/^\/portal\/login$/, [() => import("../pages/PortalLogin")]],
  [/^\/portal\/signup$/, [() => import("../pages/PortalSignup")]],
  [/^\/store\/(?!checkout$|request$)[^/]+(\/checkout)?$/, [store]],
  [/^\/book\/[^/]+$/, [bookingPage]],
  [/^\/shop(\/checkout)?$/, [websiteAround, store]],
  [/^\/book$/, [websiteAround, bookingPage]],
  [/^\/client$/, [portalParts, () => import("../pages/ClientPortal")]],
  [/^\/client\/business$/, [portalParts, () => import("../pages/ClientBusinessDashboard")]],
  [/^\/client\/commerce$/, [portalParts, () => import("../pages/ClientCommerceDashboard")]],
  [/^\/client\//, [portalParts]],
  [/^\/owner$/, [ownerParts, () => import("../pages/OwnerPortal")]],
  [/^\/owner\/(?!login$)/, [ownerParts]],
];

// What has arrived, by name. lib/namedPage.ts hands it to the app.
export const ready = new Map<string, unknown>();

// Never fails: a page that could not be fetched is asked for again by the app, which has its own error message.
export async function loadFirstPage(path: string): Promise<void> {
  const loaders = firstPages.find(([route]) => route.test(path))?.[1] ?? [];
  await Promise.all(loaders.map((load) => load().then((page) => { for (const [name, part] of Object.entries(page)) ready.set(name, part); }, () => undefined)));
}
