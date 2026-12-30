// Which address a public request came from, for per-visitor limits (audit 1 bot protection, 2026-12-21).
// cf-connecting-ip is set by Cloudflare in front of the platform and overwrites anything the caller sends, so it is used when present.
// The first x-forwarded-for entry can be typed by the caller. Which entry the edge platform appends is NOT verified yet for edge functions
// (a header check on staging is needed first), so without cf-connecting-ip this keeps the old behaviour: first entry plus user agent.
// Plain JavaScript so offline tests can import it.

const ADDRESS = /^[0-9A-Fa-f:.]{2,64}$/;

/** @param {{ get(name: string): string | null }} headers */
export function trustedVisitorAddress(headers) {
  const cf = (headers.get("cf-connecting-ip") || "").trim();
  return ADDRESS.test(cf) ? cf.toLowerCase() : "";
}

// The address to pass on (for example to Turnstile as remoteip): the trusted one, else the old first x-forwarded-for entry.
/** @param {{ get(name: string): string | null }} headers */
export function visitorAddress(headers) {
  return trustedVisitorAddress(headers) || (headers.get("x-forwarded-for") || "").split(",")[0].trim();
}

// What gets hashed into the visitor fingerprint. With a trusted address: the address alone (a user agent is free to change, so it must not
// split one visitor into many buckets). Without one: exactly the old "first forwarded entry | user agent" source, so nothing gets worse.
/** @param {string} salt @param {{ get(name: string): string | null }} headers */
export function visitorFingerprintSource(salt, headers) {
  const trusted = trustedVisitorAddress(headers);
  if (trusted) return `${salt}|ip|${trusted}`;
  const forwarded = (headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const agent = headers.get("user-agent") || "unknown";
  return `${salt}|${forwarded}|${agent}`;
}
