// The private calendar links of Google, Apple and Outlook. Pure: it only reads the address. The link is typed by a client, so ONLY these exact addresses are ever opened:
// nothing here can be pointed at our own servers, another website or a plain computer on a network.
export type Source = "google" | "apple" | "outlook";
export type LinkAnswer = { ok: true; source: Source; url: string } | { ok: false; reason: "link_unknown" | "link_is_web_page" | "link_is_public" | "link_missing" };

const KNOWN: { source: Source; host: RegExp; path: RegExp }[] = [
  { source: "google", host: /^calendar\.google\.com$/, path: /^\/calendar\/ical\/[^/]+\/private-[0-9a-z]+\/(basic|full)\.ics$/i },
  { source: "apple", host: /^p\d{1,3}-(caldav|calendars|calendarws)\.icloud\.com(\.cn)?$/, path: /^\/(published\/\d+\/|ca\/subscribe\/\d+\/)[A-Za-z0-9_\-=/.]+$/ },
  { source: "outlook", host: /^outlook\.(live|office|office365)\.com$/, path: /^\/owa\/calendar\/.+\.ics$/i },
];

export function readLink(raw: unknown): LinkAnswer {
  const typed = typeof raw === "string" ? raw.trim().replace(/^<|>$/g, "") : "";
  if (!typed) return { ok: false, reason: "link_missing" };
  if (typed.length > 1500) return { ok: false, reason: "link_unknown" };
  let url: URL;
  try { url = new URL(typed.replace(/^webcals?:\/\//i, "https://").replace(/^http:\/\//i, "https://")); } catch { return { ok: false, reason: "link_unknown" }; }
  if (url.protocol !== "https:" || url.port || url.username || url.password) return { ok: false, reason: "link_unknown" };
  const host = url.hostname.toLowerCase();
  const found = KNOWN.find((known) => known.host.test(host) && known.path.test(url.pathname) && !/%2f|%5c|\.\./i.test(url.pathname));
  if (found) return { ok: true, source: found.source, url: `https://${host}${url.pathname}` };
  // The mistakes people really make, each with its own help on the page.
  if (host === "calendar.google.com" && /\/public\//.test(url.pathname)) return { ok: false, reason: "link_is_public" };
  if (/^(calendar\.google\.com|(www\.)?icloud\.com|outlook\.(live|office|office365)\.com)$/.test(host)) return { ok: false, reason: "link_is_web_page" };
  return { ok: false, reason: "link_unknown" };
}
// A calendar server may send us on once or twice, but only to another address on the same list and of the same kind.
export function mayFollow(source: Source, from: string, location: string | null): string | null {
  if (!location) return null;
  try { const next = readLink(new URL(location, from).toString()); return next.ok && next.source === source ? next.url : null; } catch { return null; }
}
