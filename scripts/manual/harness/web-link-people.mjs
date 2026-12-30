// What the walks of Terium Web Link share (../web-link-*.mjs): made-up people with their own browsers, and the few things all of them do.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
let pw; try { pw = require("playwright"); } catch { pw = createRequire(import.meta.url)("playwright"); }
export const app = process.env.BASE_URL || "http://127.0.0.1:5199", api = process.env.STACK_URL || "http://127.0.0.1:54321", out = process.env.OUT; if (out) fs.mkdirSync(out, { recursive: true });
const axe = process.env.AXE; // path of axe.min.js, optional
let failures = 0;
export const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
export const sql = async (q) => { const r = await fetch(`${api}/walk/sql`, { method: "POST", body: JSON.stringify({ sql: q }) }); const t = await r.json(); if (!r.ok) throw new Error(t.message); return t; };
export const stamp = Date.now().toString(36), password = "a-long-password-1";
export const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const browser = await pw.chromium.launch(); const errors = [];

export async function person(name, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] }); context.setDefaultTimeout(10000);
  await context.route("**/src/lib/webLinkConfig.ts*", async (r) => { const real = await r.fetch(); const text = await real.text(); if (!/webLinkOn\s*=\s*false/.test(text)) throw new Error("The switch was not found"); await r.fulfill({ response: real, body: text.replace(/webLinkOn\s*=\s*false/, "webLinkOn = true") }); });
  const page = await context.newPage(); page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 200)}`); });
  page.open = 0; page.again = 0; const api = (r) => /\/(rest|auth|functions)\/v1\//.test(r.url());
  page.on("request", (r) => { if (api(r)) page.open += 1; }); page.on("requestfailed", (r) => { if (api(r)) page.open -= 1; });
  page.on("requestfinished", async (r) => { if (!api(r)) return; if ((await r.response())?.status() === 401) page.again = Date.now() + 2500; page.open -= 1; }); // a login that is "too new" is asked again by the page a moment later
  return Object.assign(page, { who: name, email: `${name}-${stamp}@synthetic.invalid` });
}
// "networkidle" is only told once per page load, so what a button sets off is counted here.
export async function settle(page) {
  await page.waitForLoadState("networkidle"); await page.waitForTimeout(250);
  for (let n = 0; n < 60 && (page.open > 0 || page.again > Date.now()); n += 1) await page.waitForTimeout(200);
  await page.waitForTimeout(100);
}
export async function look(page, name) {
  await settle(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(`${name}: nothing sticks out sideways`, wide <= 0, `${wide}px`);
  if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  if (axe) { await page.addScriptTag({ path: axe }).catch(() => page.evaluate(fs.readFileSync(axe, "utf8"))); const found = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)); ok(`${name}: the accessibility scan is clean`, found.length === 0, found.join("\n      ")); }
}
// Parts of a public page come in while scrolling.
export const show = async (page) => { await page.getByTestId("wlp-late").waitFor(); await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo({ top: y, behavior: "instant" }); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo({ top: 0, behavior: "instant" }); }); await page.waitForTimeout(700); };
export async function login(page, isNew) {
  await page.getByTestId("wl-door").waitFor();
  if (isNew && await page.getByRole("button", { name: "Make a login" }).isVisible().catch(() => false)) await page.getByRole("button", { name: "Make a login" }).click();
  await page.locator("#wl-email").fill(page.email); await page.locator("#wl-password").fill(password); await page.locator(".auth-submit").click(); await settle(page);
  if (await page.getByTestId("wl-sent").isVisible().catch(() => false)) { await sql(`update auth.users set email_confirmed_at = now() where email = '${page.email}'`); await page.getByRole("button", { name: "Log in" }).click(); await login(page, false); }
}
export async function join(page, link, fill) {
  await page.goto(link); await page.getByTestId("wl-door").waitFor(); ok(`${page.who}: the code is gone from the address`, !page.url().includes("invite")); await login(page, true);
  await page.getByTestId("wl-start").waitFor(); if (page.shot) await look(page, page.shot); await fill(); await page.getByRole("button", { name: /^Join/ }).click(); await settle(page);
}
export async function invite(page, name, email, side, does = "") {
  await page.getByRole("button", { name: /^Invite (a company|your supplier)/ }).click(); await page.locator("#wl-inv-name").fill(name); await page.locator("#wl-inv-mail").fill(email); await page.locator("#wl-inv-does").fill(does);
  if (side) await page.getByRole("radio", { name: new RegExp(`^${side}`) }).check();
  await page.getByRole("button", { name: "Make an invitation link" }).click(); return page.locator("#wl-invite-link").inputValue();
}
export const tab = async (page, name) => { // on a phone some pages are behind More
  const bar = page.getByRole("navigation", { name: "Your tabs" }), link = bar.getByRole("link", { name }); await bar.waitFor();
  if (await link.isVisible()) await link.click(); else { await bar.getByRole("link", { name: /^More/ }).click(); await page.getByTestId("wl-more").getByRole("link", { name }).click(); } await settle(page);
};
export const text = async (page) => { await settle(page); return page.locator("#main-content").innerText(); };
export async function add(page, button, fields, submit) {
  await page.getByRole("button", { name: button }).click(); const form = page.locator("form.wl-form").first();
  if (fields["Where on site"] !== undefined) await form.getByRole("button", { name: /^More details/ }).click();
  for (const [label, value] of Object.entries(fields)) { const field = form.getByLabel(label, { exact: true }); if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption({ label: value }); else await field.fill(value); }
  await form.getByRole("button", { name: submit }).click(); await page.getByTestId("wl-said").waitFor(); await settle(page);
}
/** The story itself. A stop halfway counts as a failure and leaves a picture of every open page. */
export async function play(story) {
  try { await story(); } catch (error) { failures += 1; console.log(`FAIL  stopped: ${error.message.slice(0, 900)}`); if (out) for (const [n, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${out}/stop-${n}.png` }).catch(() => {}); }
  ok("no errors in any browser", errors.length === 0, errors.slice(0, 5).join("\n      "));
  await browser.close();
  console.log(failures ? `${failures} FAILED` : "ALL PASSED"); process.exit(failures ? 1 : 0);
}
