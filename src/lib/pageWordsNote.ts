// Plain words around the pages for services, towns and locations. What to tell a client under a box whose words can become a page of their own. The rules are the builder's own (supabase/functions/_shared/town-pages.mjs), so the screen never promises a page that is not made.
import { MIN_DETAIL_WORDS, wordCount } from "../../supabase/functions/_shared/service-pages.mjs";

export type WordsVerdict = "" | "empty" | "short" | { like: string };
export function pageWordsNote(verdict: WordsVerdict, words: string, thing: string) {
  if (verdict === "") return `✓ This ${thing} gets its own page.`;
  if (typeof verdict === "object") return `This says almost the same as ${verdict.like}. Google sees copies as spam, so write what is different here and it gets its own page.`;
  if (!words.trim()) return "No page of its own yet.";
  if (verdict === "empty") return "Take out the web address, then it can become a page.";
  const missing = MIN_DETAIL_WORDS - wordCount(words);
  return `${missing} more ${missing === 1 ? "word" : "words"} for its own page.`;
}

// Towns the client already typed under "Where you work", as one-tap suggestions. "Chico CA, Paradise CA and nearby" gives the two towns.
export function townsFromText(text: string, taken: string[] = []) {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  const found: string[] = [];
  for (const part of text.split(/[,;\n]|\band\b/i)) {
    const name = part.replace(/^[\s\-•*]+|[\s.]+$/g, "").replace(/\s+/g, " ");
    if (name.length < 3 || name.length > 40 || !/^\p{Lu}/u.test(name) || /[=|<>:\d]|\b(area|areas|county|nearby|surrounding|national|online|nationwide|everywhere)\b/i.test(name) || used.has(name.toLowerCase())) continue;
    used.add(name.toLowerCase());
    found.push(name);
  }
  return found.slice(0, 12);
}

// Why a location has a page of its own or not, by the builder's rules (supabase/functions/_shared/location-page.mjs).
export type LocationVerdict = "" | "only_one" | "no_place" | "nothing_own" | { like: string };
export function locationNote(why: LocationVerdict) {
  if (why === "") return "✓ This location gets its own page.";
  if (why === "only_one") return "With one location your whole website is its page. Once you add a second one, each can have a page.";
  if (why === "no_place") return "No page: this location has no city.";
  if (typeof why === "object") return `No page yet: the words are almost the same as those about ${why.like}. Google sees copies as spam, so write what is different here.`;
  return `No page yet. One thing of its own is enough: its own phone number, an address customers can visit, or ${MIN_DETAIL_WORDS} words about it.`;
}

// When saved words show up on the website. live: is there a website online. at: when the update starts, null when none was queued.
export function savedNote(live: boolean, at: string | null, now = new Date()) {
  if (!live) return "Saved. It goes on your website when it is built.";
  const when = at ? new Date(at) : null;
  if (!when || Number.isNaN(when.getTime())) return "Saved. It goes on your website with the next update.";
  return when.getTime() - now.getTime() > 30 * 60_000 ? "Saved. You changed a lot today, so this goes on your website tomorrow." : "Saved. Your website updates by itself, usually within the hour.";
}
