// Does this client have a store? The portal home already asks the database once; the answer is kept for this browser tab so the bar can show "Store" on every page
// without asking again. Until it is known, the bar shows "Reports" instead, so nobody is sent to a store they do not have.
const storeKey = "nxq-has-store";
export const storeKnownEvent = "nxq-store-known";

export function knowsStore(): boolean {
  if (window.location.pathname.startsWith("/client/commerce")) return true;
  try { return window.sessionStorage.getItem(storeKey) === "1"; } catch { return false; }
}

export function rememberStore(allowed: boolean) {
  try { window.sessionStorage.setItem(storeKey, allowed ? "1" : "0"); } catch { /* private browsing: the bar keeps showing Reports */ }
  window.dispatchEvent(new Event(storeKnownEvent));
}
