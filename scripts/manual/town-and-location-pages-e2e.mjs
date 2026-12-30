// Real-browser check of town pages, location pages and search advice (2026-12-25), with a pretend account and database. Part 1: the client's screens: the setup form, /client/business/seo and /client/business/locations,
// before and after draft 75. Part 2: the pages the builder's own code makes, on a computer and a phone, with and without scripts. Nothing external is contacted.
//   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock-anon-key npx vite build --outDir /tmp/w/dist
//   DIST=/tmp/w/dist node scripts/manual/town-and-location-pages-e2e.mjs            (SHOT=dir saves pictures)
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { designConfig, normalizeDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { extraPages } from "../../supabase/functions/_shared/extra-pages.mjs";
import { finishPage } from "../../supabase/functions/_shared/page-text.mjs";
import { seoAdvice } from "../../supabase/functions/_shared/seo-advice.mjs";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");

let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : ` - ${detail}`}`); if (!pass) failures += 1; };
const dist = process.env.DIST || "dist";
const shot = process.env.SHOT;
if (shot) fs.mkdirSync(shot, { recursive: true });
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const policyOf = (file, pattern) => pattern.exec(fs.readFileSync(file, "utf8"))[1].replace("; upgrade-insecure-requests", "");
const serve = async (policy, find) => {
  const server = http.createServer((request, response) => {
    const found = find(new URL(request.url, "http://x").pathname);
    response.writeHead(found ? 200 : 404, { "content-type": types[found?.type] || "application/octet-stream", "content-security-policy": policy });
    response.end(found?.body);
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
};
const fromFolder = (folder, name) => { const file = path.join(folder, path.normalize(name)); return fs.existsSync(file) && fs.statSync(file).isFile() ? { type: path.extname(file), body: fs.readFileSync(file) } : null; };
const browser = await chromium.launch();
const problems = [];
const watch = (page) => { page.on("pageerror", (error) => problems.push(error.message)); page.on("console", (message) => { if (/Content Security Policy/i.test(message.text())) problems.push(message.text()); }); };
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const paradise = "Many homes here were rebuilt after the fire, so most of our work is new metal roofs.\nWe finished eleven of them last year, and our yard on Clark Road is ten minutes away.";
const copy = paradise.replace("homes here", "homes in Durham");
const oroville = "Older houses near the river still carry two layers of shingles. We take both off, check the boards for rot and haul everything to the county dump the same afternoon.";
const roof = "We check the whole roof, not only the leak, and most repairs take one day. You get photos before and after, and a written price before we start anything.";

// ---- Part 1: the client's screens
const app = await serve(policyOf("netlify.toml", /Content-Security-Policy = "([^"]+)"/), (name) => fromFolder(dist, name) || fromFolder(dist, "/index.html"));
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: { business_name: "Maple Roofing" } };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,content-profile,accept-profile,prefer,x-supabase-api-version" };
const plan = { website_template: "business-v2", product_tier_key: "intelligence", services: ["Roof repair", "Gutters"], service_details: [{ service: "Roof repair", text: roof }], town_details: [{ town: "Paradise", text: paradise }] };
const checkResult = { listed: true, page_words: { "/": 200, "/about.html": 18 } };
const place = (id, city, extra = {}) => ({ id, location_code: `LOC-${id}`, display_name: `${city} shop`, is_primary: id === "a", status: "active", city, state_region: "CA", seo_slug: city.toLowerCase(), phone: "", address_line1: "", structured_data: { page: {} }, ...extra });

async function open(address, { ready = true, price = 150, status = "active" } = {}) {
  const state = { saved: [], calls: [], refuse: "", locations: [place("a", "Chico", { phone: "(555) 010-3000" }), place("b", "Durham")] };
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(8000);
  await context.addInitScript((value) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); }, session);
  const page = await context.newPage();
  watch(page);
  const json = (route, body, code = 200) => route.fulfill({ status: code, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  const words = () => ({ live: true, plan, saved: state.saved });
  const places = () => ({ live: true, locations: state.locations });
  await page.route(/^https:/, (route) => {
    const url = route.request().url();
    const name = url.split("/rpc/")[1]?.split("?")[0];
    const body = name && route.request().method() === "POST" ? JSON.parse(route.request().postData() || "{}") : {};
    if (/page_words$|location_pages?$/.test(name ?? "")) {
      state.calls.push({ name, body });
      if (!ready) return json(route, { code: "PGRST202", message: "Could not find the function" }, 404);
      if (state.refuse && name.startsWith("save")) return json(route, { code: "P0001", message: state.refuse }, 400);
      if (name === "save_my_page_words") { state.saved = [...state.saved.filter((row) => row.name !== body.page_name), { kind: body.page_kind, name: body.page_name, words: body.page_words }]; return json(route, { ...words(), update_at: new Date(Date.now() + 600000).toISOString() }); }
      if (name === "save_my_location_page") { state.locations = state.locations.map((row) => (row.id === body.target_location_id ? { ...row, phone: body.details.phone, address_line1: body.details.address_line, structured_data: { page: body.details } } : row)); return json(route, places()); }
      return json(route, name === "get_my_page_words" ? words() : places());
    }
    if (name === "current_client_locations") return json(route, { locations: state.locations, tier_key: "enterprise", active_location_count: 2, effective_cap: 100, over_entitlement: false, enabled_addon_units: 0, can_enable_addon: false, can_cancel_addon: false, unit_price_cents: 0, base_price_cents: 0, addon_amount_cents: 0, internal_total_cents: 0 });
    if (name === "get_my_setup_draft") return json(route, { draft: {}, updated_at: null });
    if (name) return json(route, /_page$/.test(name) ? [] : {});
    if (url.includes("/auth/v1/user")) return json(route, user);
    const table = url.split("/rest/v1/")[1]?.split("?")[0];
    const advice = seoAdvice({ plan, address: "https://maple.com/", check: checkResult, facts: { canSave: ready, saved: state.saved, locations: state.locations } });
    const row = table === "clients" ? { id: "c1", business_name: "Maple Roofing", status, billing_status: "not_configured", notes: "", auth_user_id: user.id, monthly_price: price } : table === "projects" ? { id: "p1", client_id: "c1", website_status: "not_started" }
      : table === "project_seo_artifacts" ? { artifact_type: "local_business_schema", status: "published", last_verified_at: "2026-12-20T18:00:00Z", metadata: { checked_by: "run-website-maintenance", listed: true, pages_checked: ["/", "/town/paradise/"], advice } } : null;
    const single = (route.request().headers().accept || "").includes("pgrst.object");
    return json(route, row ? (single ? row : [row]) : single ? {} : []);
  });
  await page.goto(`${app.base}${address}`);
  return { page, context, state };
}
const picture = async (target, name) => { if (shot) await target.screenshot({ path: `${shot}/${name}.png` }); };

async function setupForm() {
  const [big, small] = await Promise.all([open("/client", { status: "lead" }), open("/client", { status: "lead", price: 100 })]);
  for (const { page } of [big, small]) { await page.getByTestId("request-website-button").click(); await page.getByTestId("setup-wizard").waitFor(); await page.fill("#services", "Roof repair"); }
  ok("Growth is not asked about towns", (await small.page.getByText("Towns you serve", { exact: true }).count()) === 0);
  await big.page.getByText("Towns you serve", { exact: true }).click();
  const box = big.page.getByTestId("town-details");
  await box.getByLabel("Add a town").fill("Paradise");
  await box.getByLabel("Add a town").press("Enter");
  await box.getByLabel("Paradise", { exact: true }).fill(paradise);
  await box.getByLabel("Add a town").fill("Durham");
  await box.getByRole("button", { name: "Add", exact: true }).click();
  await box.getByLabel("Durham", { exact: true }).fill(copy);
  ok("the setup form adds towns, and says why a copy gets no page", /This town gets its own page/.test(await box.textContent()) && /almost the same as Paradise/.test(await box.textContent()), await box.textContent());
  await picture(box, "setup-towns");
  await big.page.setViewportSize({ width: 390, height: 844 });
  ok("the form fits a phone", (await sideways(big.page)) <= 0);
  await picture(box, "setup-towns-phone");
  await box.getByRole("button", { name: "Remove Durham" }).click();
  ok("a town can be taken off again", (await box.getByLabel("Durham", { exact: true }).count()) === 0);
  await Promise.all([big, small].map((item) => item.context.close()));
}

async function seoPage() {
  const { page, context, state } = await open("/client/business/seo#your-words");
  const advice = page.getByTestId("seo-advice");
  const box = page.getByTestId("page-words");
  await box.waitFor();
  ok("the SEO page says what to do next, and a link leads to the boxes", /One service has no page of its own/.test(await advice.innerText()) && /only 18 words/.test(await advice.innerText()) && (await advice.getByRole("link", { name: "Write about them" }).getAttribute("href")) === "/client/business/seo#your-words", await advice.innerText());
  ok("the boxes start with the client's words, and there is nothing to save yet", (await box.getByLabel("Paradise", { exact: true }).inputValue()) === paradise && (await box.getByRole("button", { name: "Nothing to save yet" }).isDisabled()));
  await box.getByLabel("Gutters", { exact: true }).fill(oroville);
  await box.getByRole("button", { name: "Remove Paradise" }).click();
  await box.getByRole("button", { name: "Save my words" }).click();
  await box.getByText(/usually within the hour/).waitFor();
  const sent = state.calls.filter((call) => call.name === "save_my_page_words").map((call) => call.body);
  ok("only the two changes are sent, the removed town as empty", sent.length === 2 && sent[0].page_name === "Gutters" && sent[0].page_words === oroville && sent[1].page_name === "Paradise" && sent[1].page_words === "", JSON.stringify(sent));
  state.refuse = "Leave web addresses out of the text.";
  await box.getByLabel("Gutters", { exact: true }).fill(`${oroville} More at www.example.com`);
  await box.getByRole("button", { name: "Save my words" }).click();
  await box.getByRole("alert").waitFor();
  ok("a refused text says why and stays in the box", /Gutters: Leave web addresses/.test(await box.getByRole("alert").innerText()) && /www\.example/.test(await box.getByLabel("Gutters", { exact: true }).inputValue()));
  if (shot) await page.screenshot({ path: `${shot}/seo-page.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  ok("the SEO page fits a phone", (await sideways(page)) <= 0);
  if (shot) await page.screenshot({ path: `${shot}/seo-page-phone.png`, fullPage: true });
  await context.close();
}

async function locationsPage() {
  const { page, context, state } = await open("/client/business/locations");
  const forms = page.getByTestId("location-page");
  await forms.nth(1).waitFor();
  ok("each location says whether it has a page and what is missing", /gets its own page/.test(await forms.nth(0).innerText()) && /No page yet. One thing of its own is enough/.test(await forms.nth(1).innerText()));
  await forms.nth(1).getByText("Edit what the page says").click();
  await forms.nth(1).getByLabel("Customers can visit this location").check();
  await forms.nth(1).getByRole("button", { name: "Save this location" }).click();
  ok("an address is asked for before it is saved", /Enter the street address/.test(await forms.nth(1).getByRole("alert").innerText()) && !state.calls.some((call) => call.name === "save_my_location_page"));
  await forms.nth(1).getByLabel("Street address").fill("12 Main St");
  await forms.nth(1).getByLabel("Monday", { exact: true }).check();
  await forms.nth(1).getByRole("button", { name: "Save this location" }).click();
  await forms.nth(1).getByText(/Saved\. Your website updates/).waitFor();
  const sent = state.calls.find((call) => call.name === "save_my_location_page").body;
  ok("the details are sent and the page is promised right away", sent.target_location_id === "b" && sent.details.address_line === "12 Main St" && sent.details.customers_visit === true && JSON.stringify(sent.details.hours) === '[{"weekday":1,"start":"09:00","end":"17:00"}]' && /gets its own page/.test(await forms.nth(1).innerText()), JSON.stringify(sent));
  await picture(forms.nth(1), "location-form");
  await page.setViewportSize({ width: 390, height: 844 });
  ok("the locations page fits a phone", (await sideways(page)) <= 0);
  await picture(forms.nth(1), "location-form-phone");
  await context.close();
}

async function beforeTheDraft() {
  const [seo, locations] = await Promise.all([open("/client/business/seo", { ready: false }), open("/client/business/locations", { ready: false })]);
  await seo.page.getByText("Pages read", { exact: true }).waitFor();
  await locations.page.getByText("Durham shop").waitFor();
  await Promise.all([seo, locations].map((item) => item.page.waitForTimeout(400)));
  ok("before the database update both forms are simply not there", (await seo.page.getByTestId("page-words").count()) === 0 && (await locations.page.getByTestId("location-page").count()) === 0 && !/Write about them/.test(await seo.page.locator("main").last().innerText()));
  await Promise.all([seo, locations].map((item) => item.context.close()));
}
await Promise.all([setupForm(), seoPage(), locationsPage(), beforeTheDraft()]);

// ---- Part 2: the pages
const plain = {
  business: { name: "Maple Roofing", type: "Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Butte County" }, brand: { headline: "Roofs that last.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: [{ title: "Roof repair", description: "Leaks, storm damage and worn shingles." }, { title: "Gutters", description: "Cleaning and repair." }],
  trust: { points: ["Fair prices"] }, about: { heading: "About us", body: "Local." }, seo: { enabled: true, title: "Maple", description: "Roofs." }, leads: { enabled: false }, analytics: { enabled: false }, pages: ["home", "services", "about", "contact"].map((id) => ({ id, enabled: true })),
};
const looks = {
  dark: { theme_key: "midnight_blue" }, light: { theme_key: "fresh_green", color_mode: "light", site_style: "signature" },
  block: { theme_key: "warm_earth", color_mode: "light", design: normalizeDesign({ opening: "block", services: "list", corners: "round" }) },
};
const locations = [
  { ...place("a", "Chico", { phone: "(555) 010-3000", address_line1: "12 Main St", postal_code: "95926" }), structured_data: { page: { words: oroville, customers_visit: true, hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: "08:00", end: "17:00" })) } } },
  place("b", "Durham", { phone: "(555) 010-4000" }),
];
const make = (options) => extraPages({ plan: { ...plan, town_details: [...plan.town_details, { town: "Oroville", text: oroville }] }, config: plain, locations, locationServices: [{ location_id: "a", service_name: "Roof repair", summary: "" }], look: { options, multiPage: true }, origin: "", listed: true });
let look = looks.dark;
let made = make(look);
const site = await serve(policyOf("templates/business-v2/_headers", /Content-Security-Policy:\s*(.+)/), (name) => {
  const file = `${name}${name.endsWith("/") ? "index.html" : ""}`.slice(1);
  if (made.files[file]) return { type: ".html", body: made.files[file] };
  if (name === "/site.config.js") return { type: ".js", body: `export const siteConfig = ${JSON.stringify({ ...made.config, design: { themeKey: look.theme_key, colorMode: look.color_mode || "dark", styleKey: look.site_style, ...designConfig(look.design) } })};` };
  const found = fromFolder("templates/business-v2", `/${file}`);
  return found && file.endsWith(".html") ? { ...found, body: finishPage(found.body.toString(), made.config, { origin: "", path: name, listed: true, links: ["index.html", "services.html"].includes(file) ? made.links : undefined }).html } : found;
});
for (const [name, options] of Object.entries(looks)) {
  look = options; made = make(options);
  await Promise.all([1280, 390].map(async (width) => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    watch(page);
    const see = async (address, file) => { await page.goto(`${site.base}${address}`, { waitUntil: "networkidle" }); if (shot) await page.screenshot({ path: `${shot}/${file}-${name}-${width}.png`, fullPage: true }); return (await page.locator("main").innerText()).replace(/\s+/g, " "); };
    const town = await see("/town/paradise/", "town");
    ok(`${name}, ${width} wide: the town page shows the client's words and fits`, /Roofing in Paradise/i.test(town) && town.includes("eleven of them last year") && /Oroville/.test(town) && (await sideways(page)) <= 0, town);
    const chico = await see("/locations/chico/", "location");
    ok(`${name}, ${width} wide: the location page shows address, hours and words and fits`, /12 Main St/.test(chico) && /8 AM to 5 PM/.test(chico) && /two layers of shingles/.test(chico) && (await sideways(page)) <= 0, chico);
    await see("/", "home");
    ok(`${name}, ${width} wide: the home page links to towns and locations and still fits`, (await page.locator('a[href="/town/oroville/"]').isVisible()) && (await page.locator('a[href="/locations/durham/"]').isVisible()) && (await sideways(page)) <= 0);
    if (name === "dark" && width === 1280) {
      await page.locator('a[href="/town/oroville/"]').click(); await page.waitForURL("**/town/oroville/");
      await page.getByRole("link", { name: "Paradise", exact: true }).click(); await page.waitForURL("**/town/paradise/");
      await page.getByRole("link", { name: "Roof repair", exact: true }).click(); await page.waitForURL("**/service/roof-repair/");
      ok("a visitor can go from the home page to a town, to another town and to a service", true);
    }
    await page.close();
  }));
}
const reader = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
await reader.goto(`${site.base}/`);
const links = await reader.locator('a[href^="/town/"], a[href^="/locations/"]').evaluateAll((all) => all.map((link) => link.getAttribute("href")));
await reader.goto(`${site.base}/locations/chico/`);
ok("a reader without scripts finds the same links and all the words", links.length === 4 && /two layers of shingles/.test(await reader.locator("main").innerText()), links.join());
ok("no script error and nothing blocked by the security rules", problems.length === 0, problems.slice(0, 3).join(" | "));
await browser.close(); app.server.close(); site.server.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll town and location page browser checks passed.");
process.exit(failures ? 1 : 0);
