// "Find a free domain" for a business name. Ideas come from plain rules (no AI, no cost). Whether a name is taken is asked at Verisign, the company that runs
// every .com and .net, straight from the browser: a public, free lookup. Other endings are left out on purpose: the free lookups for them are not reliable
// (one said a well-known .co address did not exist, 2026-12-25).

export const finderEndings = ["com", "net"] as const;
export const maxIdeas = 24;
const maxLabel = 63;
const fillerWords = new Set(["the", "and", "of", "a", "an", "llc", "inc", "co", "corp", "ltd", "company"]);

export type NameCheck = "free" | "taken" | "unknown";
export type FinderResult = { domain: string; state: NameCheck };

function words(text: string): string[] {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/['’`]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
}

/** Names to try, best first. `extra` is a town or what the business does. Empty when the name has no letters or numbers a .com can hold. */
export function domainIdeas(businessName: string, extra = ""): string[] {
  const all = words(businessName);
  if (!all.length) return [];
  const main = all.filter((word) => !fillerWords.has(word));
  const core = main.length ? main : all;
  const full = core.join("");
  const short = core.length > 2 ? core.slice(0, 2).join("") : "";
  const added = words(extra);
  const ideas = [
    full, all.join(""), core.join("-"),
    ...(added.length ? [`${full}${added.join("")}`, `${added.join("")}${full}`, short && `${short}${added.join("")}`, `${core[0]}${added.join("")}`] : []),
    short, `${full}co`, `get${full}`, `the${full}`, `${full}hq`, `my${full}`, `go${full}`, `${full}online`, `hello${full}`, `try${full}`, `${full}now`, `${full}shop`, `${full}team`, `visit${full}`,
    short && `${short}co`, short && `get${short}`, short && `the${short}`, core.length > 1 ? core[0] : "",
  ];
  return [...new Set(ideas)].filter((idea): idea is string => Boolean(idea) && idea.length >= 2 && idea.length <= maxLabel).slice(0, maxIdeas);
}

export async function checkDomain(domain: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<NameCheck> {
  const ending = domain.split(".").pop() || "";
  if (!(finderEndings as readonly string[]).includes(ending)) return "unknown";
  try {
    const res = await fetcher(`https://rdap.verisign.com/${ending}/v1/domain/${encodeURIComponent(domain)}`, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
    return res.status === 404 ? "free" : res.status === 200 ? "taken" : "unknown";
  } catch {
    return "unknown";
  }
}

/** Checks every idea with every ending, eight at a time, and keeps the best-first order (.com before .net for the same name). */
export async function findDomains(businessName: string, extra: string, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<FinderResult[]> {
  const domains = domainIdeas(businessName, extra).flatMap((idea) => finderEndings.map((ending) => `${idea}.${ending}`));
  const results: FinderResult[] = new Array(domains.length);
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < domains.length && !signal?.aborted) {
      const index = next++;
      results[index] = { domain: domains[index], state: await checkDomain(domains[index], signal, fetcher) };
    }
  }));
  return results.filter(Boolean);
}
