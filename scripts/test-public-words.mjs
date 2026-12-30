// Offline test: online stores and booking pages say their own words before any script runs (netlify/edge-functions/public-words.ts with src/lib/clientPageWords.ts).
// It runs the REAL edge function, in Node with a pretend database, and once more in Deno (the engine Netlify uses) to prove that every file it needs loads there.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { bookingWords, maxProductsInWords, storeWords } from "../src/lib/clientPageWords.ts";
import { pageHtml, publicPages } from "../src/lib/publicPages.ts";
import { putWords, wordsFromMarkup } from "../src/lib/pageWords.ts";
import { isPrivatePath } from "../src/lib/pageMeta.ts";
import publicWords, { config } from "../netlify/edge-functions/public-words.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed += 1; };
const home = pageHtml(fs.readFileSync("index.html", "utf8"), publicPages[0], "<h1>Terium home words</h1>");
const facts = (html) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);

const variant = (over = {}) => ({ id: "v1", title: "Small", price: 12, available_quantity: 5, inventory_policy: "deny", ...over });
const store = {
  store: { name: "Maple & Moss", slug: "maple-moss", currency: "USD", payment_note: "pretend-note", venmo_url: "https://venmo.com/pretend" },
  products: [
    { id: "p1", name: "Cedar candle", slug: "cedar-candle", short_description: "Warm cedar.", description: "Warm cedar and smoke.\nBurns for 40 hours.", base_price: 12, compare_at_price: 20, image_url: "https://img.example.com/a.jpg", variants: [variant(), variant({ id: "v2", title: "Large", price: 18 })] },
    { id: "p2", name: "Plain soap </script><img src=x>", slug: "plain-soap", description: "", base_price: 6, variants: [variant({ price: 6, available_quantity: 0 })] },
  ],
};
const profile = { about: "Small batches, poured by hand.", contact_email: "hello@example.com", contact_phone: "555 010 2020", social_url: "https://instagram.com/pretend" };
const content = { story: { heading: "How we started", body: "At a kitchen table." }, contact: { business_hours: "Mon to Fri 9 to 5" }, policies: { returns: "30 days." }, announcement: { enabled: false, text: "pretend-hidden-notice" } };
const booking = { display_name: "Harbor Cuts", intro: "Walk in or book.", timezone: "America/Los_Angeles", cancellation_policy: "Tell us a day before.", services: [{ service_key: "cut", name: "Haircut", duration_minutes: 45 }], hours: [{ weekday: 0, start: "10:00", end: "14:00" }, { weekday: 1, start: "09:00", end: "17:30" }] };

// ---------- the real function with a pretend database
const asked = [];
let answers = {};
let publicKey = "pretend-public-key";
globalThis.Netlify = { env: { get: (name) => ({ VITE_SUPABASE_URL: "https://pretend.supabase.co", VITE_SUPABASE_ANON_KEY: publicKey })[name] } };
globalThis.fetch = async (url, init) => {
  const name = String(url).split("/rpc/")[1];
  asked.push({ name, body: JSON.parse(init.body), headers: init.headers });
  const answer = answers[name];
  if (answer === "slow") return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("too slow"))));
  if (answer === "down") return new Response("no", { status: 500 });
  return Response.json(answer ?? null);
};
const warn = console.warn; console.warn = () => {};
const policy = "default-src 'self'";
const open = async (address, over = {}, method = "GET", shell = home) => {
  answers = { get_public_stripe_ready_commerce_storefront: store, get_public_store_profile: profile, get_public_commerce_website_content: content, get_public_booking_page: booking, ...over };
  asked.length = 0;
  const response = await publicWords(new Request(`https://www.example.com${address}`, { method }), { next: async () => new Response(shell, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": policy, "content-length": "10", etag: "old", "cache-control": "no-cache" } }) });
  return { response, html: await response.text() };
};
const kept = (response) => response.headers.get("netlify-cdn-cache-control");

const shop = await open("/store/maple-moss");
check("a store says its name, products, prices, story, hours, policies and contact without scripts", ["<title>Maple &amp; Moss</title>", "<h1>Maple &amp; Moss</h1>", "<h3>Cedar candle</h3>", "From $12.00, was $20.00", "Burns for 40 hours.", "Options: Small, Large", "How we started", "At a kitchen table.", "Mon to Fri 9 to 5", "30 days.", 'href="mailto:hello@example.com"', 'href="tel:5550102020"'].every((part) => shop.html.includes(part)), shop.html);
check("a sold out product says so", shop.html.includes("$6.00. Sold out"));
check("the home page's own words are gone from a client's page", !shop.html.includes("Terium") && (shop.html.match(/<h1>/g) || []).length === 1 && (shop.html.match(/<title>/g) || []).length === 1);
check("what the page does not show stays out", !/pretend-hidden-notice|pretend-note|venmo/.test(shop.html));
check("a product name cannot add its own code to the page", !shop.html.includes("<img src=x>") && (shop.html.match(/<\/script>/g) || []).length === (home.match(/<\/script>/g) || []).length + 1);
const graph = facts(shop.html)["@graph"];
check("the facts for search engines match the words", graph[0].name === "Maple & Moss" && graph[1].itemListElement[0].item.offers.price === "12.00" && graph[1].itemListElement[0].item.offers.availability.endsWith("InStock") && graph[1].itemListElement[1].item.offers.availability.endsWith("OutOfStock"));
const onSite = await Promise.all(["/store/maple-moss/on-site", "/book/maple-cuts/on-site", "/store/maple-moss/on-site-unlisted"].map((address) => open(address)));
check("on a client's website the main address has no host, so it is always the address the visitor is on; an unlisted site gets none", onSite[0].html.includes('<link rel="canonical" href="/shop" />') && onSite[1].html.includes('<link rel="canonical" href="/book" />') && onSite.every(({ html }) => (html.match(/rel="canonical"/g) || []).length <= 1 && !html.includes("www.example.com/")) && !onSite[2].html.includes("canonical") && onSite[2].html.includes('content="noindex"'));
check("the main address is the store's own address on the site that answered", shop.html.includes('<link rel="canonical" href="https://www.example.com/store/maple-moss" />'));
check("the page keeps its security headers and drops the ones that no longer fit", shop.response.headers.get("content-security-policy") === policy && !shop.response.headers.get("etag") && !shop.response.headers.get("content-length") && shop.response.headers.get("cache-control") === "no-cache");
check("a complete answer is kept for a few minutes", /max-age=300/.test(kept(shop.response) || ""));
check("only the three public questions of the page are asked, with the public key and nothing about the visitor", asked.map((item) => item.name).sort().join() === "get_public_commerce_website_content,get_public_store_profile,get_public_stripe_ready_commerce_storefront"
  && asked.every((item) => JSON.stringify(item.body) === '{"store_slug_value":"maple-moss"}' && Object.keys(item.headers).sort().join() === "apikey,authorization,content-type"));

publicKey = "sb_publishable_pretend";
await open("/store/maple-moss");
check("Supabase's new kind of public key is sent as the key only, never as a login token", asked.length === 3 && asked.every((item) => item.headers.apikey === publicKey && !("authorization" in item.headers)));
publicKey = "pretend-public-key";

const book = await open("/book/harbor-cuts");
check("a booking page says its services, times and rules without scripts", ["<title>Book with Harbor Cuts</title>", "Haircut, 45 minutes", "Monday: 9:00 AM to 5:30 PM", "Sunday: 10:00 AM to 2:00 PM", "America/Los Angeles", "Tell us a day before."].every((part) => book.html.includes(part)) && book.html.indexOf("Monday") < book.html.indexOf("Sunday") && facts(book.html).name === "Harbor Cuts", book.html);

const plain = (html) => html.includes('<div id="root"></div>') && !html.includes("Terium home words") && html.includes('src="/src/main.tsx"');
const awake = setInterval(() => {}, 200); // Node may stop while only a time limit is left
const began = Date.now();
const slow = await open("/store/maple-moss", { get_public_stripe_ready_commerce_storefront: "slow" });
check("a slow database never holds the page up: the plain page goes out within two seconds and is not kept", plain(slow.html) && Date.now() - began < 2000 && !kept(slow.response) && !slow.html.includes("noindex"));
clearInterval(awake);
const down = await open("/book/harbor-cuts", { get_public_booking_page: "down" });
check("a database error gives the plain page, not kept, and does not tell search engines to leave", plain(down.html) && !kept(down.response) && !down.html.includes("noindex"));
const half = await open("/store/maple-moss", { get_public_store_profile: "down" });
check("without the About text the products still go out, but that half answer is not kept", half.html.includes("Cedar candle") && !kept(half.response));
const closed = await open("/store/closed-shop", { get_public_stripe_ready_commerce_storefront: null });
check("a store that is not open shows no words and is left out of search", plain(closed.html) && closed.html.includes('content="noindex"') && !closed.html.includes("Small batches"));
for (const address of ["/store/checkout", "/store/request", "/store/maple-moss/checkout", "/store/maple-moss/account", "/store/..%2f", "/store/"]) {
  const quiet = await open(address);
  check(`${address} asks the database nothing`, asked.length === 0 && plain(quiet.html));
}
const sent = await open("/store/maple-moss", {}, "POST");
check("anything but opening a page is passed on untouched", asked.length === 0 && sent.html === home);
const changed = await open("/store/maple-moss", {}, "GET", "<!doctype html><p>something else</p>");
check("PLANTED BUG caught: a page it does not know is passed on whole instead of breaking", changed.html.includes("something else"));
delete globalThis.Netlify;
check("without the public settings the plain page goes out", plain((await open("/store/maple-moss")).html));
console.warn = warn;
check("it runs for stores and booking pages only, and a crash falls back to the normal page", config.path.join() === "/store/*,/book/*" && config.onError === "bypass" && config.cache === "manual");
check("the pages it adds words to are public ones", !isPrivatePath("/store/maple-moss") && !isPrivatePath("/book/harbor-cuts"));

// ---------- the text helpers
const many = storeWords({ store: { name: "Big" }, products: Array.from({ length: 900 }, (_, index) => ({ name: `Item ${index}`, slug: `i${index}`, base_price: 1, variants: [] })) }, null, null, "https://www.example.com/store/big");
check("a very big store stays a reasonable size", (many.words.match(/<h3>/g) || []).length === maxProductsInWords && many.words.length + many.head.length < 60000);
check("odd data never breaks it", [null, undefined, 5, [], {}, { store: null }, { store: { name: 7 } }].every((row) => storeWords(row, row, row, "https://a.example") === null && bookingWords(row, "https://a.example") === null)
  && storeWords({ store: { name: "A" }, products: [null, 4, { name: "B", variants: "x" }] }, [], "x", "https://a.example").words.includes("<h3>B</h3>"));
check("words are put in once, also when it is done twice", putWords(putWords(home, { title: "a", description: "b", words: "<h1>one</h1>" }), { title: "c", description: "d", words: "<h1>two</h1>" }).match(/<h1>/g).length === 1);
check("a page is boiled down to its words", wordsFromMarkup('<main><nav><a href="/x">Menu</a></nav><h2>A <span>b</span></h2><div>c<br/>d</div><p aria-hidden="true">no</p><div data-not-words="">no</div><button>no</button><a href="/go"><b>Card</b><div>line</div></a><a href="javascript:x">bad</a><ul><li>1st</li><li>2nd</li></ul><p>03</p></main>')
  === '<h2>A b</h2><p>c d</p><p>Card</p><p><a href="/go">line</a></p><p>bad</p><ul><li>1st</li><li>2nd</li></ul>', wordsFromMarkup('<h2>A <span>b</span></h2><div>c<br/>d</div><a href="/go"><b>Card</b><div>line</div></a>'));

// ---------- Deno, the engine Netlify runs it in
const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
const url = pathToFileURL(path.resolve("netlify/edge-functions/public-words.ts")).href;
const code = `const { default: run } = await import(${JSON.stringify(url)}); console.warn = () => {}; const r = await run(new Request("https://a.example/store/x"), { next: async () => new Response(${JSON.stringify(home)}, { headers: { "content-type": "text/html" } }) }); console.log((await r.text()).includes('<div id="root"></div>') ? "ran" : "wrong");`;
const run = spawnSync(deno, ["eval", "--no-config", "--no-lock", "--node-modules-dir=manual", code], { encoding: "utf8", timeout: 60000 });
check("the function loads and runs in Deno", run.stdout.trim() === "ran", `${run.stdout}${run.stderr}`.slice(0, 600));
console.log(failed ? `\n${failed} public words check(s) failed.` : "\nAll public words checks passed.");
process.exit(failed ? 1 : 0);
