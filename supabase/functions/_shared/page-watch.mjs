// Did a live page change although we published nothing? The first look at a version is remembered; a later look at the SAME version that differs is suspicious.
// It must differ on two looks in a row before it counts, so a publish that is just going through never raises an alarm. One alarm per change, not one per look.
export async function fingerprint(parts) {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts))));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function watchPage({ previous, commit, settled, print }) {
  if (!commit || !settled || !print) return { watch: previous || null, changed: false };
  if (!previous?.print || previous.commit !== commit) return { watch: { commit, print }, changed: false };
  if (previous.print === print) return { watch: { commit, print }, changed: false };
  if (previous.told === print) return { watch: previous, changed: false };
  if (previous.seen === print) return { watch: { commit, print: previous.print, told: print }, changed: true };
  return { watch: { commit, print: previous.print, seen: print, ...(previous.told ? { told: previous.told } : {}) }, changed: false };
}

// The scripts and styles a page loads from its own address, at most `limit`. A page can look untouched while one of these was swapped.
export function ownAssets(html, base, limit = 12) {
  const found = new Set();
  for (const match of html.matchAll(/<(?:script[^>]+src|link[^>]+href)\s*=\s*["']([^"'#]+)["']/gi)) {
    try { const url = new URL(match[1], base); if (url.origin === new URL(base).origin && /\.(m?js|css)$/i.test(url.pathname)) found.add(url.toString()); } catch { /* not an address */ }
    if (found.size >= limit) break;
  }
  return [...found];
}
