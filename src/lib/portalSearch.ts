// "Find anything" search for the client portal. Pure logic (no React): given what the client typed, rank the portal pages by label, hint and a few plain-words
// phrases people actually say ("change my hours"). A later step mounts a search box over this; the logic is separate so a test can prove it.
import type { QuickLinkItem } from "./quickLinks";

export type SearchPhrase = { href: string; phrases: string[] };

// Plain-words shortcuts: what a client might type, mapped to the page that does it.
export const portalSearchPhrases: SearchPhrase[] = [
  { href: "/client/booking", phrases: ["change my hours", "opening hours", "appointments", "bookings", "book a time", "cancel appointment"] },
  { href: "/client/today", phrases: ["today", "who is coming", "todays requests", "my day"] },
  { href: "/client/files", phrases: ["upload logo", "upload photo", "add a picture", "documents"] },
  { href: "/client/account", phrases: ["my plan", "my account", "subscription", "what do i pay for", "whats included", "usage", "my details", "sign out", "log out"] },
  { href: "/client/billing", phrases: ["invoice", "receipt", "pay", "payment", "cancel plan", "change plan", "upgrade"] },
  { href: "/client/business/leads", phrases: ["contacts", "messages", "who contacted me", "enquiries"] },
  { href: "/client/business/changes", phrases: ["edit my website", "change my site", "update text", "redesign"] },
  { href: "/client/domain", phrases: ["web address", "url", "dot com", "custom domain", "find a domain", "buy a domain", "domain name ideas"] },
  { href: "/client/security-privacy", phrases: ["delete my data", "download my data", "export my data", "privacy"] },
  { href: "/client/shield", phrases: ["security", "spam", "bots", "hacked", "is my site safe", "is my site down", "backup", "ssl"] },
  { href: "/client/help", phrases: ["how do i", "how to", "step by step", "questions", "faq", "manual", "instructions", "support"] },
  { href: "/client/members", phrases: ["membership", "member list", "renewals"] },
];

export type SearchResult = { link: QuickLinkItem; score: number };

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

// Higher score = better match. 0 means no match. Stops at `limit` results; an empty or one-letter query returns nothing (no noise).
export function searchPortal(query: string, links: QuickLinkItem[], limit = 6): SearchResult[] {
  const q = normalize(query);
  if (q.length < 2) return [];
  const words = q.split(" ");
  const byHref = new Map<string, string[]>();
  for (const entry of portalSearchPhrases) byHref.set(entry.href, entry.phrases.map(normalize));
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    if (seen.has(link.href)) continue;
    seen.add(link.href);
    const label = normalize(link.label);
    const hint = normalize(link.hint);
    const phrases = byHref.get(link.href) ?? [];
    let score = 0;
    if (label === q) score += 100;
    else if (label.startsWith(q)) score += 80;
    else if (label.includes(q)) score += 60;
    if (phrases.some((p) => p === q)) score += 90;
    else if (phrases.some((p) => p.includes(q) || q.includes(p))) score += 55;
    if (hint.includes(q)) score += 30;
    // every typed word found somewhere on the card or in its phrases
    const haystack = `${label} ${hint} ${phrases.join(" ")}`;
    if (score === 0 && words.every((w) => haystack.includes(w))) score += 20;
    if (score > 0) results.push({ link, score });
  }
  return results.sort((a, b) => b.score - a.score || a.link.label.localeCompare(b.link.label)).slice(0, Math.max(1, limit));
}
