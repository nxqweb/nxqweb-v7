// A client's own website can show their store at /shop and their booking page at /book. The website passes those addresses on to this app (supabase/functions/_shared/site-parts.mjs
// writes the rules), so the visitor stays on the client's address, with the client's menu and colors around the page. Inside the app nothing changes: every page still thinks in
// /store/<name> and /book/<name>, and the two functions at the end translate.
// What belongs to the website is read from /site-parts.json on the SAME address. On our own address that file does not exist, so /shop and /book are simply "not found" here.
// Nobody ever signs in on a client's address: a shopper's account opens on our own address instead, so a website that was broken into can never see a password or a sign-in.
// The file belongs to one client's site: it is checked again here, and it can only ever change that site's own pages. No imports, because main.tsx uses this file.
export type SiteParts = {
  name: string; logo: string; showName: boolean;
  links: { label: string; href: string }[]; // the website's own menu
  shop: string; book: string; // the names in /store/<name> and /book/<name>, or ""
  home: string; // this app's own address, where shopper accounts live
  listed: boolean; look: unknown;
};

const name = /^[a-z0-9][a-z0-9-]{0,99}$/;
const sitePath = /^\/(shop(\/(checkout|request))?|book)\/?$/;
export const isSitePath = (pathname: string) => sitePath.test(pathname);

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
// Only pages of this very site: "/", "/services.html", "/#about". Never another address, never a script.
const ownPage = /^\/(?:[a-z0-9-]+\.html)?(?:#[a-z0-9-]+)?$/i;
const ownPicture = /^\/brand\/[a-z0-9][a-z0-9._-]{0,80}\.(?:png|jpe?g|webp|svg)$/i;

export function readSiteParts(raw: unknown): SiteParts | null {
  const source = record(raw);
  const slug = (value: unknown) => (typeof value === "string" && name.test(value) ? value : "");
  const shop = slug(source.shop), book = slug(source.book), title = text(source.name, 120);
  if (!title || (!shop && !book)) return null;
  const links = (Array.isArray(source.links) ? source.links : []).map((item) => ({ label: text(record(item).label, 40), href: text(record(item).href, 80) })).filter((item) => item.label && ownPage.test(item.href)).slice(0, 8);
  let home = "";
  try { const url = new URL(text(source.app, 200)); if (url.protocol === "https:" && url.pathname === "/" && !url.search && !url.username) home = url.origin; } catch { /* checked right below */ }
  if (!home) return null;
  const logo = text(source.logo, 120);
  return { name: title, logo: ownPicture.test(logo) ? logo : "", showName: source.show_name !== false, links, shop, book, home, listed: source.listed !== false, look: source.look };
}

let place: SiteParts | null = null;
export const sitePlace = () => place;
export const setSitePlace = (next: SiteParts | null) => { place = next; };

// Asked for once, before the first page is drawn, and only on /shop and /book. Gives up after four seconds: the page is then "not found" instead of half a page.
export async function openSitePlace(): Promise<SiteParts | null> {
  try {
    const answer = await fetch("/site-parts.json", { signal: AbortSignal.timeout(4000) });
    if (answer.ok) place = readSiteParts(await answer.json());
  } catch { /* our own address, or no connection */ }
  return place;
}

// "/shop/checkout" on the client's website -> "/store/maple/checkout". Anything else, and every address on our own site, stays as it is.
export function innerPath(pathname: string): string {
  if (!place || !isSitePath(pathname)) return pathname;
  const [part, page] = pathname.split("/").filter(Boolean);
  if (part === "book") return place.book ? `/book/${place.book}` : pathname;
  if (!place.shop) return pathname;
  return page === "request" ? "/store/request" : `/store/${place.shop}${page ? `/${page}` : ""}`;
}

// The other way round, for links and for the address bar.
export function shownPath(path: string): string {
  if (!place) return path;
  const [bare, search = ""] = path.split("?");
  const [part, slug, page] = bare.split("/").filter(Boolean);
  if (part === "book" && slug === place.book) return "/book";
  if (part !== "store" || !place.shop) return path;
  if (slug === "request" && new URLSearchParams(search).get("store") === place.shop) return "/shop/request";
  if (slug === place.shop && page === "account") return `${place.home}${path}`;
  return slug === place.shop ? `/shop${page ? `/${page}` : ""}${search ? `?${search}` : ""}` : path;
}

// The booking page on a client's website. Only for things that exist there alone (the ticket): our own address has no /book without a name.
export const siteBookingPage = "/book";
