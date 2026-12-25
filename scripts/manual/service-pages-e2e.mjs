// Real-browser check of "a page for each service" (2026-12-25). Part 1: the client's setup form with a pretend account: Growth gets a box per service, Starter does not, and the words are saved and sent.
// Part 2: the pages the builder's own code makes from those words, on a computer and a phone, in several looks, with and without scripts. Nothing external is contacted.
//   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock-anon-key npx vite build --outDir /tmp/w/dist
//   DIST=/tmp/w/dist node scripts/manual/service-pages-e2e.mjs            (SHOT=dir saves pictures)
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { designConfig, normalizeDesign } from "../../supabase/functions/_shared/design-mixer.mjs";
import { applyPageText } from "../../supabase/functions/_shared/page-text.mjs";
import { chooseServicePages, parseServiceDetails, servicePageHtml, withServiceLinks } from "../../supabase/functions/_shared/service-pages.mjs";
const { chromium } = createRequire(process.env.PW_FROM || "/opt/node-tools/node_modules/")("playwright");

let failures = 0;
const ok = (name, pass, detail = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass || !detail ? "" : ` - ${detail}`}`); if (!pass) failures += 1; };
const dist = process.env.DIST || "dist";
const shot = process.env.SHOT;
if (shot) fs.mkdirSync(shot, { recursive: true });
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const appPolicy = /Content-Security-Policy = "([^"]+)"/.exec(fs.readFileSync("netlify.toml", "utf8"))[1].replace("; upgrade-insecure-requests", "");
const sitePolicy = /Content-Security-Policy:\s*(.+)/.exec(fs.readFileSync("templates/business-v2/_headers", "utf8"))[1].replace("; upgrade-insecure-requests", "");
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

// ---- Part 1: the form
const app = await serve(appPolicy, (name) => fromFolder(dist, name) || fromFolder(dist, "/index.html"));
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: { business_name: "Maple Roofing" } };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,apikey,content-type,x-client-info,content-profile,accept-profile,prefer,x-supabase-api-version" };
const roof = "We check the whole roof: not only the leak. Most repairs take one day, and rain only moves the date.\nPhotos before and after\nA written price before we start\nWe clean up after ourselves every day";
async function openForm(tier, draft = {}) {
  const saves = [];
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(8000);
  await context.addInitScript((value) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(value)); localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); }, session);
  const page = await context.newPage();
  watch(page);
  const json = (route, body) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
  await page.route(/^https:/, (route) => {
    const url = route.request().url();
    const name = url.split("/rpc/")[1]?.split("?")[0];
    if (name === "get_my_setup_draft") return json(route, { draft, updated_at: Object.keys(draft).length ? new Date().toISOString() : null });
    if (name === "save_my_setup_draft") { saves.push(JSON.parse(route.request().postData()).p_draft); return json(route, { ok: true, updated_at: new Date().toISOString() }); }
    if (name) return json(route, /_page$/.test(name) ? [] : {});
    if (url.includes("/auth/v1/user")) return json(route, user);
    const table = url.split("/rest/v1/")[1]?.split("?")[0];
    const client = { id: "c1", business_name: "Maple Roofing", status: "lead", billing_status: "not_configured", notes: "", auth_user_id: user.id, ...PLAN[tier] };
    const row = table === "clients" ? client : table === "projects" ? { id: "p1", client_id: "c1", website_status: "not_started" } : null;
    const single = (route.request().headers().accept || "").includes("pgrst.object");
    return json(route, row ? (single ? row : [row]) : single ? {} : []);
  });
  await page.goto(`${app.base}/client`);
  if (!Object.keys(draft).length) await page.getByTestId("request-website-button").click(); // with saved answers the form opens by itself
  await page.getByTestId("setup-wizard").waitFor();
  return { page, context, saves };
}
const PLAN = { starter: { monthly_price: 50 }, growth: { monthly_price: 100 } };
const [starter, growth] = await Promise.all([openForm("starter"), openForm("growth")]);
for (const { page } of [starter, growth]) await page.fill("#services", "Roof repair, Gutters");
ok("Starter is not asked for service pages it does not get", (await starter.page.getByText("More about each service").count()) === 0);
await growth.page.getByText("More about each service").click();
const boxes = growth.page.getByTestId("service-details");
ok("Growth gets a box for each service", (await boxes.locator("label").allTextContents()).join() === "Roof repair,Gutters");
await boxes.getByLabel("Roof repair").pressSequentially("We check the whole roof ");
ok("typing works letter by letter, and says how many words are missing", (await boxes.getByLabel("Roof repair").inputValue()) === "We check the whole roof " && /20 more words for its own page/.test(await boxes.textContent()), await boxes.textContent());
await boxes.getByLabel("Roof repair").fill(roof);
ok("with enough words the service gets its own page", /This service gets its own page/.test(await boxes.textContent()) && /No page of its own yet/.test(await boxes.textContent()));
if (shot) await boxes.screenshot({ path: `${shot}/service-form.png` });
await growth.page.waitForTimeout(2200);
const saved = growth.saves.at(-1)?.serviceDetailsText ?? "";
ok("the words are saved to the account", saved.startsWith("Roof repair = We check the whole roof: not only"), saved);
await growth.page.setViewportSize({ width: 390, height: 844 });
ok("nothing runs off a phone screen", (await sideways(growth.page)) <= 0);
const back = await openForm("growth", growth.saves.at(-1));
ok("on another device the box is open and filled in, lines included", (await back.page.getByTestId("service-details").getByLabel("Roof repair").inputValue()) === roof);
await Promise.all([starter, growth, back].map((item) => item.context.close()));

// ---- Part 2: the pages
const text = "We clean, repair and replace gutters on homes and small shops, and we take the old ones away. A normal house takes us half a day. We test the whole run with water before we leave.";
const plan = { website_template: "business-v2", product_tier_key: "growth", service_details: parseServiceDetails(`${saved}\nGutters = ${text}`) };
const plain = {
  business: { name: "Maple Roofing", type: "Roofing", phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California" }, brand: { headline: "Roofs that last.", primaryCta: "Request an estimate", secondaryCta: "View services" },
  services: [{ title: "Roof repair", description: "Leaks, storm damage and worn shingles." }, { title: "Gutters", description: "Cleaning, repair and new gutters." }, { title: "Inspections", description: "A clear report on your roof." }],
  trust: { points: ["Fair prices"] }, about: { heading: "About us", body: "Local." }, seo: { enabled: true, title: "Maple", description: "Roofs." }, leads: { enabled: false }, analytics: { enabled: false }, pages: ["home", "services", "about", "contact"].map((id) => ({ id, enabled: true })),
};
const looks = {
  dark: { theme_key: "midnight_blue" }, light: { theme_key: "fresh_green", color_mode: "light", site_style: "signature" },
  block: { theme_key: "warm_earth", color_mode: "light", design: normalizeDesign({ opening: "block", services: "list", corners: "round" }) },
};
const pages = chooseServicePages(plan, plain.services);
const config = withServiceLinks(plain, pages);
ok("two described services give two pages", pages.map((page) => page.path).join() === "/service/roof-repair/,/service/gutters/");
let look;
const site = await serve(sitePolicy, (name) => {
  const page = pages.find((item) => item.path === name);
  if (page) return { type: ".html", body: servicePageHtml({ page, all: config.services, business: config.business, primaryCta: config.brand.primaryCta, options: look, origin: "", listed: true }) };
  if (name === "/site.config.js") return { type: ".js", body: `export const siteConfig = ${JSON.stringify({ ...config, design: { themeKey: look.theme_key, colorMode: look.color_mode || "dark", styleKey: look.site_style, ...designConfig(look.design) } })};` };
  const file = fromFolder("templates/business-v2", name === "/" ? "/index.html" : name);
  return file && name.endsWith(".html") ? { ...file, body: applyPageText(file.body.toString(), config).html } : file;
});
for (const [name, options] of Object.entries(looks)) {
  look = options;
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    watch(page);
    await page.goto(`${site.base}/service/roof-repair/`, { waitUntil: "networkidle" });
    const box = await page.locator("h1").boundingBox();
    ok(`${name}, ${width} wide: the page shows its words and fits the screen`, (await page.locator("h1").innerText()) === "Roof repair" && (await page.locator(".place-words li").count()) === 3 && (await sideways(page)) <= 0 && box.x >= 0);
    if (shot) await page.screenshot({ path: `${shot}/service-${name}-${width}.png`, fullPage: true });
    if (name === "dark" && width === 1280) {
      await page.goto(`${site.base}/services.html`, { waitUntil: "networkidle" });
      ok("with scripts the card still links to the page, and a service without a page has no link", (await page.locator(".service-card a").count()) === 2);
      if (shot) await page.screenshot({ path: `${shot}/service-cards.png`, fullPage: true });
      await page.getByRole("link", { name: "Gutters", exact: true }).click();
      await page.waitForURL("**/service/gutters/");
      await page.getByRole("link", { name: "Roof repair", exact: true }).click();
      await page.waitForURL("**/service/roof-repair/");
      await page.getByRole("link", { name: "All services" }).click();
      await page.waitForURL("**/services.html");
      ok("a visitor can go from the cards to a service, to another one and back", true);
    }
    await page.close();
  }
}
const quiet = await browser.newContext({ javaScriptEnabled: false });
const reader = await quiet.newPage();
await reader.goto(`${site.base}/services.html`);
const link = await reader.locator(".service-card a").first().getAttribute("href");
await reader.goto(`${site.base}${link}`);
ok("a reader without scripts finds the same link and all the words", link === "/service/roof-repair/" && /written price before we start/.test(await reader.locator("main").innerText()));
ok("no script error and nothing blocked by the security rules", problems.length === 0, problems.slice(0, 3).join(" | "));
await browser.close(); app.server.close(); site.server.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll service page browser checks passed.");
process.exit(failures ? 1 : 0);
