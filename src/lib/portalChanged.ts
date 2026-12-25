// The portal home is drawn by a few parts that each read their own facts. When one of them changes something (the setup was sent), it says so here and the others read again.
export const PORTAL_CHANGED = "terium-portal-changed";

export function tellPortalChanged() {
  window.dispatchEvent(new Event(PORTAL_CHANGED));
}
