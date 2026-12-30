// Real-browser check of the booking page in a client's own look and of the owner's "Look of your page" card (scripts/manual/harness/booking.html, in-memory data, no network).
//   npx vite --port 5199 --host 127.0.0.1     then     AXE=/path/to/axe.min.js node scripts/manual/booking-look-e2e.mjs
// AXE (axe-core's axe.min.js) is optional; without it the accessibility sweep only checks widths and overflow. SHOTS=<folder> saves a picture of every failing mix.
import fs from "node:fs";
import { createRequire } from "node:module";
import { DESIGN_FIELDS, LOGO_SPOTS } from "../../supabase/functions/_shared/design-mixer.mjs";
import { SITE_THEME_KEYS } from "../../supabase/functions/_shared/site-options.mjs";
const { chromium } = createRequire(process.env.PW_FROM || "/node-tools/node_modules/")("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const axe = process.env.AXE ? fs.readFileSync(process.env.AXE, "utf8") : "";
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const browser = await chromium.launch();
const pageErrors = [];
const canvas = await browser.newPage({ viewport: { width: 240, height: 120 } });
await canvas.setContent('<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 120" width="240" height="120"><rect x="10" y="10" width="220" height="100" rx="20" fill="#1d7a4a"/><circle cx="60" cy="60" r="30" fill="#fff"/></svg>');
const picture = await canvas.screenshot({ omitBackground: true });
const logo = `data:image/png;base64,${picture.toString("base64")}`;
await canvas.close();
const look = (extra = {}) => ({ theme_key: "warm_earth", color_mode: "light", logo_spot: "header", logo_size: "medium", opening: "split", services: "cards", fonts: "classic", corners: "soft", brand_color: "", logo: "", ...extra });
async function open(query, { width = 1280, context } = {}) {
  const ctx = context ?? await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(`${base}/scripts/manual/harness/booking.html?${query}`, { waitUntil: "networkidle" });
  return page;
}
const withLook = (value) => `seed=1&reset=1&setlook=${encodeURIComponent(JSON.stringify(value))}`;

// ===== a visitor books on a page with a look
let page = await open(withLook(look({ theme_key: "bold_red", color_mode: "dark", opening: "block", services: "tiles", fonts: "strong" })));
ok("the page wears the look and there is still exactly one main heading", (await page.locator("main.booking-look[data-theme=bold_red][data-mode=dark]").count()) === 1 && (await page.locator("h1").count()) === 1 && /Oswald/.test(await page.locator("h1").evaluate((el) => getComputedStyle(el).fontFamily)));
await page.getByRole("button", { name: "Send request" }).click();
await page.waitForTimeout(80);
ok("sending without a service moves to the first service and says what is missing", (await page.evaluate(() => document.activeElement?.id)) === "book-service" && (await page.locator("#err-service").count()) === 1);
await page.keyboard.press("Space");
await page.keyboard.press("ArrowRight");
ok("services work with the keyboard alone", (await page.locator(".bk-service.is-picked").innerText()).includes("Hair color"));
await page.locator("#book-day").selectOption({ index: 2 });
await page.locator(".booking-slot").first().click();
await page.getByLabel("Your name").fill("Pat Visitor");
await page.getByLabel("Email", { exact: true }).fill("pat@example.com");
await page.getByRole("button", { name: "Send request" }).click();
await page.getByTestId("booking-done").waitFor();
ok("the request arrives with the service that was picked", (await page.evaluate(() => window.__submits.at(-1).serviceKey)) === "color" && (await page.locator("main.booking-look").count()) === 1);
await page.context().close();

page = await open("seed=1&reset=1");
ok("no saved look: the standard page, with the drop-down", (await page.locator(".booking-look").count()) === 0 && (await page.locator("select#book-service").count()) === 1);
await page.context().close();
page = await open(`${withLook(look())}&lookload=fail`);
ok("the look cannot be read: the standard page still opens", (await page.locator(".booking-look").count()) === 0 && (await page.getByTestId("booking-form").count()) === 1);
await page.context().close();

// ===== the owner picks a look, visitors get it
const shared = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
page = await open("seed=1&reset=1&view=owner", { context: shared });
const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const card = page.getByTestId("booking-look");
await card.getByText("Fresh green").click();
await card.getByText("Dark page").click();
await page.getByTestId("design-opening").getByText("Side by side").click();
await page.getByTestId("design-services").getByText("Clean list").click();
await page.setInputFiles("#booking-logo", { name: "logo.png", mimeType: "image/png", buffer: picture });
await card.getByText("Right side of the top bar").click();
const preview = page.getByTestId("booking-look-preview").locator(".booking-look");
ok("the preview follows every choice at once", await preview.evaluate((el) => el.dataset.theme === "fresh_green" && el.dataset.mode === "dark" && el.dataset.opening === "split" && el.dataset.services === "list" && el.dataset.logoSpot === "bar_right"));
ok("the computer preview is really side by side; the phone one is stacked", await (async () => {
  const beside = () => preview.evaluate((el) => el.querySelector(".bk-main").getBoundingClientRect().left > el.querySelector(".bk-intro").getBoundingClientRect().right - 2);
  const computer = await beside(); await card.getByRole("button", { name: "Phone" }).click(); await page.waitForTimeout(120); const phone = await beside(); await card.getByRole("button", { name: "Computer" }).click(); return computer && !phone;
})());
ok("the preview does not recolor the owner's own screen or its tab title", before === (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) && !(await page.title()).includes("Book with"));
ok("the preview adds no second heading, form or tab stop", (await page.locator("h1").count()) === 1 && (await page.locator(".booking-look-preview form").count()) === 0 && (await page.locator(".booking-look-preview [inert]").count()) === 1);
ok("nothing is saved before the button", (await page.evaluate(() => (window.__owner || []).filter((x) => "look" in x).length)) === 0);
await card.getByRole("button", { name: "Save this look" }).click();
await card.getByText("Saved. Your booking page has its new look.").waitFor();
let visitor = await open("", { context: shared });
ok("visitors get exactly the saved look, logo included", await visitor.locator("main.booking-look").evaluate((el) => el.dataset.theme === "fresh_green" && el.dataset.opening === "split" && el.dataset.logoSpot === "bar_right" && el.querySelector(".bk-bar img").naturalWidth > 0));
await visitor.close();
await card.getByRole("button", { name: "Match my website" }).click();
ok("\"Match my website\" fills in the website's colors and keeps the logo", await preview.evaluate((el) => el.dataset.theme === "ocean_blue" && Boolean(el.dataset.logoSpot)));
page.once("dialog", (dialog) => void dialog.accept());
await card.getByRole("button", { name: "Back to the standard look" }).click();
await card.getByText("back to the standard look").waitFor();
visitor = await open("", { context: shared });
ok("going back gives visitors the standard page again", (await visitor.locator(".booking-look").count()) === 0);
await page.setInputFiles("#booking-logo", { name: "bad.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><script>1</script></svg>') });
ok("an unsafe picture is refused in plain words", (await card.getByRole("alert").innerText()).includes("cannot use safely"));
await shared.close();
page = await open("seed=1&reset=1&view=owner&look=off");
ok("before the database part exists the owner sees no look card", (await page.getByTestId("booking-look").count()) === 0 && (await page.getByTestId("booking-page-settings").count()) === 1);
await page.context().close();
page = await open("seed=1&reset=1&view=owner&gw=fail");
await page.getByTestId("booking-look").getByRole("button", { name: "Save this look" }).click();
ok("a failed save says so and leaks no database text", /could not be saved/.test(await page.getByTestId("booking-look").getByRole("alert").innerText()) && !/duplicate key/.test(await page.locator("body").innerText()));
await page.context().close();

// ===== many mixes: readable, nothing wider than the screen, nothing covered
const value = (field, i) => DESIGN_FIELDS[field].options[i % DESIGN_FIELDS[field].options.length].value;
const colors = ["", "#7a1f3d", "#ffd23f", "#00ff66", "#777777", "#0000ff", "#ffffff", "#000000"];
const total = Number(process.env.MIXES || 90);
const queue = Array.from({ length: total }, (_, i) => ({ i, width: [1280, 390, 820, 320][i % 4], look: look({ theme_key: SITE_THEME_KEYS[i % SITE_THEME_KEYS.length], color_mode: Math.floor(i / 3) % 2 ? "dark" : "light", logo_spot: LOGO_SPOTS[i % 9], logo_size: value("logo_size", Math.floor(i / 9)), opening: value("opening", i + Math.floor(i / 20)), services: value("services", Math.floor(i / 4)), fonts: value("fonts", Math.floor(i / 5)), corners: value("corners", Math.floor(i / 2)), brand_color: colors[i % 8], logo: i % 5 === 4 ? "" : logo }) }));
const bad = [];
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let item = queue.shift(); item; item = queue.shift()) {
    const tab = await open(withLook(item.look), { width: item.width });
    await tab.locator(".bk-service").first().click();
    await tab.locator("#book-day").selectOption({ index: 2 });
    await tab.locator(".booking-slot").first().click();
    if (item.i % 3 === 0) { await tab.getByRole("button", { name: "Send request" }).click(); await tab.waitForTimeout(80); } // error texts too
    await tab.evaluate(() => { document.activeElement?.blur(); });
    if (axe) await tab.addScriptTag({ content: axe });
    const found = await tab.evaluate(async () => {
      const problems = [];
      if (document.documentElement.scrollWidth > innerWidth) problems.push(`wider than the screen by ${document.documentElement.scrollWidth - innerWidth}`);
      for (const el of document.querySelectorAll(".bk-title, .bk-lead, .bk-service strong, .booking-slot, .wide-btn")) if (el.getBoundingClientRect().right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 2) problems.push(`cut off: ${el.className}`);
      const box = (el) => el?.getBoundingClientRect();
      const logoBox = box(document.querySelector(".bk-logo")); const titleBox = box(document.querySelector(".bk-title"));
      if (logoBox && Math.min(logoBox.right, titleBox.right) - Math.max(logoBox.left, titleBox.left) > 1 && Math.min(logoBox.bottom, titleBox.bottom) - Math.max(logoBox.top, titleBox.top) > 1) problems.push("the logo covers the name");
      const badge = document.querySelector(".bk-logo-badge");
      if (badge) for (const y of [0, 0.35, 0.7, 1]) { scrollTo(0, y * document.documentElement.scrollHeight); const b = box(badge); for (const el of document.querySelectorAll(".bk-main > .panel")) { const p = box(el); if (Math.min(b.right, p.right) - Math.max(b.left, p.left) > 1 && Math.min(b.bottom, p.bottom) - Math.max(b.top, p.top) > 1) problems.push("the badge covers the form"); } }
      scrollTo(0, 0);
      if (window.axe) { const result = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }); problems.push(...result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => `${n.target} ${(n.any[0]?.message || "").slice(0, 110)}`).join(" ; ")}`)); }
      return [...new Set(problems)];
    });
    if (found.length) { bad.push(`#${item.i} ${item.width} ${Object.values({ ...item.look, logo: item.look.logo ? "logo" : "no logo" }).join(" ")}\n      ${found.join("\n      ")}`); if (process.env.SHOTS) await tab.screenshot({ path: `${process.env.SHOTS}/booking-look-${item.i}.png`, fullPage: true }); }
    await tab.context().close();
  }
}));
ok(`${total} mixes in four widths: nothing cut off or covered${axe ? ", no accessibility problem" : ""}`, bad.length === 0, `${bad.length} bad\n   ${bad.slice(0, 8).join("\n   ")}`);
ok("no script errors anywhere", pageErrors.length === 0, pageErrors.slice(0, 3).join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll booking look browser checks passed");
process.exit(failures ? 1 : 0);
