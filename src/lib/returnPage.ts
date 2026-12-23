// When a login runs out, people used to log in again and land on the main page. The portal page they were on is remembered for this browser tab only, and only as our own path.
const KEY = "nxq-return-page";
const PORTAL = /^\/(client|owner)(\/[A-Za-z0-9/_-]*)?$/;

export function safeReturnPage(value: unknown, area: "client" | "owner"): string {
  if (typeof value !== "string" || value.length > 300) return `/${area}`;
  const [path, search = ""] = value.split("?");
  if (!PORTAL.test(path) || path.includes("//") || !(path === `/${area}` || path.startsWith(`/${area}/`))) return `/${area}`;
  return /^[A-Za-z0-9=&_.%-]*$/.test(search) && search ? `${path}?${search}` : path;
}

export function rememberPage(location: { pathname: string; search: string }, storage: Pick<Storage, "setItem"> | null = tabStorage()) {
  if (!PORTAL.test(location.pathname)) return;
  try { storage?.setItem(KEY, `${location.pathname}${location.search}`); } catch { /* private mode: they land on the main page, as before */ }
}

export function takeReturnPage(area: "client" | "owner", storage: Pick<Storage, "getItem" | "removeItem"> | null = tabStorage()): string {
  try {
    const page = safeReturnPage(storage?.getItem(KEY), area);
    storage?.removeItem(KEY);
    return page;
  } catch { return `/${area}`; }
}

function tabStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
}
