// Runs on Netlify for /store/... and /book/... only. Client stores and booking pages are drawn by scripts in the visitor's browser, and many AI assistants and link previews
// never run scripts. This puts the store's or booking page's own words into the page before it is sent (src/lib/clientPageWords.ts). Rules:
// - everybody gets the same page, so search engines are never shown something else than visitors;
// - it asks only for the data the page itself loads, with the same public key, and nothing about a visitor is read, kept or passed on;
// - if anything is slow or fails, the normal page goes out (after 1.5 seconds at the latest), and `onError: "bypass"` covers a crash of this file;
// - a finished answer is kept for 5 minutes, so a busy store does not ask the database again for every visit. The page itself always loads live data.
import { bookingWords, emptyPage, storeWords } from "../../src/lib/clientPageWords.ts";
import { putWords, type PageWords } from "../../src/lib/pageWords.ts";

type Context = { next: () => Promise<Response> };
type Reading = { page: PageWords; keep: boolean };
const settings = (name: string) => (globalThis as unknown as { Netlify?: { env: { get: (name: string) => string | undefined } } }).Netlify?.env.get(name)?.trim() ?? "";

async function ask(name: string, body: Record<string, string | number>, signal: AbortSignal): Promise<unknown> {
  const key = settings("VITE_SUPABASE_ANON_KEY");
  const base = settings("VITE_SUPABASE_URL").replace(/\/+$/, "");
  if (!key || !/^https?:\/\//.test(base)) throw new Error("The public database address is not set.");
  // Supabase's new public key ("sb_...") is not a login token and is refused when it is sent as one.
  const answer = await fetch(`${base}/rest/v1/rpc/${name}`, { method: "POST", headers: { "content-type": "application/json", apikey: key, ...(key.startsWith("sb_") ? {} : { authorization: `Bearer ${key}` }) }, body: JSON.stringify(body), signal });
  if (!answer.ok) throw new Error(`${name} answered ${answer.status}`);
  return answer.json();
}

async function read(kind: "store" | "book", slug: string, address: string): Promise<Reading> {
  const signal = AbortSignal.timeout(1500);
  try {
    if (kind === "book") {
      const row = await ask("get_public_booking_page", { slug_value: slug }, signal);
      return { page: bookingWords(row, address) ?? emptyPage(kind, true), keep: true };
    }
    const store = { store_slug_value: slug };
    // The About text and the website content are extras: without them the products still go out, but that half answer is not kept.
    let whole = true;
    const extra = (name: string) => ask(name, store, signal).catch(() => { whole = false; return null; });
    const [row, profile, content] = await Promise.all([ask("get_public_stripe_ready_commerce_storefront", store, signal), extra("get_public_store_profile"), extra("get_public_commerce_website_content")]);
    // A big store answers with its first 48 products; one more read brings about 200 to 500 others in short form, still within the same 1.5 seconds.
    const total = Number((row as { shelf?: { total?: number } } | null)?.shelf?.total) || 0;
    const more = total ? await ask("get_public_store_shelf_part", { ...store, part_number: 1, part_count: Math.min(10, Math.max(1, Math.floor(total / 200))) }, signal).catch(() => { whole = false; return null; }) : null;
    return { page: storeWords(row, profile, content, address, more) ?? emptyPage(kind, true), keep: whole };
  } catch (error) {
    console.warn(`public-words: ${error instanceof Error ? error.message : "failed"}`);
    return { page: emptyPage(kind, false), keep: false };
  }
}

export default async function publicWords(request: Request, context: Context): Promise<Response> {
  const url = new URL(request.url);
  const [kind, slug = "", ...rest] = url.pathname.split("/").filter(Boolean);
  const words = kind === "store" || kind === "book" ? kind : null;
  // The same page on a client's own website (/shop or /book there) is asked for with "on-site" at the end: then our address must not stand in it as the main one.
  const onSite = rest.length === 1 && /^on-site(-unlisted)?$/.test(rest[0]);
  // Checkout and request pages have no words of their own.
  const readable = words !== null && (!rest.length || onSite) && /^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug) && !(kind === "store" && (slug === "checkout" || slug === "request"));
  if (request.method !== "GET" || !words) return context.next();
  const reading = readable ? read(words, slug, onSite ? "" : `${url.origin}/${words}/${slug}`) : Promise.resolve<Reading>({ page: emptyPage(words, false), keep: false });
  const [response, { page: found, keep }] = await Promise.all([context.next(), reading]);
  // There the main address is "/shop" or "/book" without a host: that always means the address the visitor is on, so no address from outside can ever end up in the page.
  const siteHead = rest[0] === "on-site-unlisted" ? `<meta name="robots" content="noindex" />` : `<link rel="canonical" href="/${words === "store" ? "shop" : "book"}" />`;
  const page = onSite ? { ...found, head: `${found.head ?? ""}${siteHead}` } : found;
  if (response.status !== 200 || !/text\/html/i.test(response.headers.get("content-type") ?? "")) return response;
  const shell = await response.text();
  let html = shell;
  try { html = putWords(shell, page); } catch (error) { console.warn(`public-words: ${error instanceof Error ? error.message : "failed"}`); }
  const headers = new Headers(response.headers);
  for (const name of ["content-length", "content-encoding", "etag", "last-modified"]) headers.delete(name); // they described the page before the words were added
  if (keep && html !== shell) headers.set("netlify-cdn-cache-control", "public, max-age=300, stale-while-revalidate=3600");
  return new Response(html, { status: 200, headers });
}

export const config = { path: ["/store/*", "/book/*"], cache: "manual", onError: "bypass" };
