// Real-browser check (2026-12-25): Terium's own pages, an online store and a booking page read the same with and without scripts, and the hidden words never show or stay behind.
// Builds the site into a temporary folder with a pretend database address, serves it with the real edge function in front, and answers every database question here. Nothing external is contacted.
// Run: node scripts/manual/public-words-e2e.mjs   (SHOT=dir saves pictures without scripts)
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import publicWords from "../../netlify/edge-functions/public-words.ts";
import { publicPages } from "../../src/lib/publicPages.ts";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");

let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : ` - ${detail}`}`); if (!pass) failures += 1; };
const settings = { VITE_SUPABASE_URL: "https://pretend.supabase.co", VITE_SUPABASE_ANON_KEY: "pretend-public-key" };
const dist = fs.mkdtempSync(path.join(os.tmpdir(), "public-words-"));
const built = spawnSync(path.resolve("node_modules/.bin/vite"), ["build", "--outDir", dist, "--emptyOutDir"], { encoding: "utf8", env: { ...process.env, ...settings } });
if (built.status) { console.log(built.stderr); process.exit(1); }

const variant = { id: "v1", title: "Standard", price: 12, available_quantity: 5, inventory_policy: "deny" };
const answers = {
  get_public_stripe_ready_commerce_storefront: { store: { name: "Maple & Moss", slug: "maple-moss", currency: "USD" }, products: [{ id: "p1", name: "Cedar candle", slug: "cedar-candle", description: "Warm cedar and smoke.", base_price: 12, image_urls: [], variants: [variant] }, { id: "p2", name: "Linen spray", slug: "linen-spray", description: "Fresh and light.", base_price: 9, image_urls: [], variants: [{ ...variant, id: "v2", price: 9 }] }] },
  get_public_store_profile: { about: "Small batches, poured by hand.", contact_email: "hello@example.com", contact_phone: "555 010 2020", social_url: "" },
  get_public_commerce_website_content: { story: { heading: "How we started", body: "At a kitchen table." }, contact: { business_hours: "Mon to Fri 9 to 5" }, policies: { returns: "Thirty days." } },
  get_public_booking_page: { display_name: "Harbor Cuts", intro: "Walk in or book.", timezone: "America/Los_Angeles", minimum_lead_minutes: 60, maximum_advance_days: 30, cancellation_policy: "Tell us a day before.", services: [{ service_key: "cut", name: "Haircut", duration_minutes: 45 }], hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "09:00", end: "17:00" })) },
};
globalThis.Netlify = { env: { get: (name) => settings[name] } };
globalThis.fetch = async (url) => Response.json(answers[String(url).split("/rpc/")[1]] ?? null);
const policy = /Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync("netlify.toml", "utf8"))[1].replace("; upgrade-insecure-requests", "");
const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png" };
const file = (name) => [name, `${name}.html`, "/index.html"].map((item) => path.join(dist, path.normalize(item))).find((item) => fs.existsSync(item) && fs.statSync(item).isFile());
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const found = file(url.pathname);
  const plain = async () => new Response(fs.readFileSync(found), { headers: { "content-type": types[path.extname(found)] || "application/octet-stream", "content-security-policy": policy } });
  const answer = /^\/(store|book)\//.test(url.pathname) ? await publicWords(new Request(url), { next: plain }) : await plain();
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
});
await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const flat = (text) => text.replace(/\s+/g, " ").trim();

async function visit(address, javaScriptEnabled, ready) {
  const context = await browser.newContext({ javaScriptEnabled, viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (process.env.TALK) { page.on("console", (message) => console.log(address, message.text())); page.on("requestfailed", (request) => console.log(address, request.method(), request.url(), request.failure()?.errorText)); }
  page.on("console", (message) => { if (/Content Security Policy|hydrat/i.test(message.text())) errors.push(message.text()); });
  await page.route(/^https:/, (route) => {
    const name = route.request().url().split("/rpc/")[1];
    return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,content-profile,accept-profile,x-supabase-api-version" }, body: JSON.stringify(answers[name] ?? null) });
  });
  let flashed = false;
  if (javaScriptEnabled) {
    // The hidden words must be invisible from the very first moment, before the app has started.
    await page.goto(base + address, { waitUntil: "commit" });
    flashed = await page.locator(".nxq-words").isVisible().catch(() => false);
    await page.locator(ready).first().waitFor({ timeout: 8000 }).catch(async () => { errors.push(`not ready: ${flat(await page.locator("body").innerText()).slice(0, 300)}`); });
    await page.waitForTimeout(300);
  } else await page.goto(base + address);
  if (!javaScriptEnabled && process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, `words${address.replace(/\W+/g, "-")}.png`), fullPage: true });
  const seen = {
    lines: (await page.locator("#root").evaluate((root) => root.innerText)).split("\n").map(flat).filter(Boolean), text: flat(await page.locator("#root").evaluate((root) => root.innerText)), all: flat(await page.locator("#root").evaluate((root) => root.textContent)),
    headings: (await page.locator("#root h1").allInnerTexts()).map(flat), left: await page.locator(".nxq-words").count(), title: await page.title(), errors, flashed,
  };
  await context.close();
  return seen;
}
const loose = (text) => text.toLowerCase().replace(/[^a-z0-9$]+/g, "");
const visits = await Promise.all([...publicPages.map((item) => item.path), "/store/maple-moss", "/book/harbor-cuts"].map(async (address) => [address, await visit(address, false), await visit(address, true, address.startsWith("/store") ? "#root :text('Cedar candle')" : address.startsWith("/book") ? "#root :text('Pick a service')" : "#root h1:not(.nxq-words h1)")]));
for (const [address, plain, scripted] of visits) {
  ok(`${address}: words are there without scripts`, plain.text.length > (address.startsWith("/book") ? 150 : 200) && plain.headings.length === 1, `${plain.text.length} characters`);
  ok(`${address}: visitors with scripts never see the plain words, and none are left behind`, !scripted.flashed && scripted.left === 0 && !scripted.errors.length, JSON.stringify(scripted.errors));
  ok(`${address}: same tab title and headline with and without scripts`, plain.title === scripted.title && scripted.headings.some((line) => loose(line) === loose(plain.headings[0])), JSON.stringify([plain.title, scripted.title, plain.headings, scripted.headings]));
}
const own = visits.filter(([address]) => publicPages.some((item) => item.path === address));
for (const [address, plain, scripted] of own) {
  // Every line a reader without scripts gets must be on the page itself, apart from the closing list of links.
  const lines = plain.lines.slice(0, plain.lines.indexOf("More pages"));
  const missing = lines.filter((line) => !line.split(/(?<=[.!?|\t]) /).every((piece) => loose(scripted.all).includes(loose(piece))));
  ok(`${address}: nothing is said that the page does not say`, missing.length === 0, missing.slice(0, 3).join(" | "));
}
const [, shop, shopScripted] = visits.find(([address]) => address === "/store/maple-moss");
for (const words of ["Cedar candle", "Linen spray", "At a kitchen table.", "Mon to Fri 9 to 5", "Thirty days.", "$12.00"]) ok(`store: "${words}" with and without scripts`, shop.text.includes(words) && shopScripted.all.includes(words));
const [, cuts, cutsScripted] = visits.find(([address]) => address === "/book/harbor-cuts");
for (const words of ["Harbor Cuts", "Walk in or book.", "Haircut", "Tell us a day before."]) ok(`booking: "${words}" with and without scripts`, cuts.text.includes(words) && cutsScripted.all.includes(words));
await browser.close(); server.close(); fs.rmSync(dist, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll public words browser checks passed.");
process.exit(failures ? 1 : 0);
