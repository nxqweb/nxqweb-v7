// What this client has, kept for this browser tab, so the tabs of the portal are right from the first moment on every page and the database is not asked again each time.
// It is tied to the signed-in person: somebody else signing in on the same screen never gets the tabs of the one before.
import { hasUntilKnown, type PortalHas } from "./portalTabs";

const hasKey = "nxq-portal-has";
export type KnownHas = { user: string; at: number; has: PortalHas };

export function readKnownHas(): KnownHas | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(hasKey) || "null") as KnownHas | null;
    if (!value || typeof value.user !== "string" || typeof value.at !== "number" || !value.has || typeof value.has !== "object") return null;
    const has = { ...hasUntilKnown };
    for (const key of Object.keys(has) as (keyof PortalHas)[]) has[key] = value.has[key] === true;
    return { user: value.user, at: value.at, has };
  } catch { return null; }
}

export function rememberHas(user: string, has: PortalHas) {
  try { window.sessionStorage.setItem(hasKey, JSON.stringify({ user, at: Date.now(), has } satisfies KnownHas)); } catch { /* private browsing: the bar asks again on the next page */ }
}

export function forgetHas() {
  try { window.sessionStorage.removeItem(hasKey); } catch { /* nothing was kept */ }
}
