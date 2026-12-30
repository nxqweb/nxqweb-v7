// Buying only Web Link, in a real browser against the local back end (scripts/manual/README.md): a company without a website signs up, asks for a plan, reads the owner's answer, pays on a made-up payment page, runs jobs and stops.
// The owner answers on /owner/web-link. Draft 92 has to be in that database. The switch in src/lib/webLinkConfig.ts stays off in the code; this check turns it on only inside its own browsers.
// Start: OUT=/tmp/wl node scripts/manual/web-link-plan-e2e.mjs
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
let pw; try { pw = require("playwright"); } catch { pw = createRequire(import.meta.url)("playwright"); }
const app = process.env.BASE_URL || "http://127.0.0.1:5199", api = process.env.STACK_URL || "http://127.0.0.1:54321", out = process.env.OUT; if (out) fs.mkdirSync(out, { recursive: true });
const axe = process.env.AXE; // path of axe.min.js, optional
let failures = 0;
const ok = (name, cond, detail = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${detail}`); } };
const sql = async (q) => { const r = await fetch(`${api}/walk/sql`, { method: "POST", body: JSON.stringify({ sql: q }) }); const t = await r.json(); if (!r.ok) throw new Error(t.message); return t; };
const stamp = Date.now().toString(36), password = "a-long-password-1";
const browser = await pw.chromium.launch(); const errors = [];

async function person(name, width = 1280) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, permissions: ["clipboard-read", "clipboard-write"] }); context.setDefaultTimeout(10000);
  await context.route("**/src/lib/webLinkConfig.ts*", async (r) => { const real = await r.fetch(); const text = await real.text(); if (!/webLinkOn\s*=\s*false/.test(text)) throw new Error("The switch was not found"); await r.fulfill({ response: real, body: text.replace(/webLinkOn\s*=\s*false/, "webLinkOn = true") }); });
  const page = await context.newPage(); page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`)); page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 200)}`); });
  return Object.assign(page, { who: name, email: `${name}-${stamp}@synthetic.invalid` });
}
const settle = (page) => page.waitForLoadState("networkidle").then(() => page.waitForTimeout(250));
async function look(page, name) {
  await settle(page);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(`${name}: nothing sticks out sideways`, wide <= 0, `${wide}px`);
  if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
  if (axe) { await page.addScriptTag({ path: axe }).catch(() => page.evaluate(fs.readFileSync(axe, "utf8"))); const found = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa", "best-practice"] })).violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`)); ok(`${name}: the accessibility scan is clean`, found.length === 0, found.join("\n      ")); }
}
async function login(page, isNew) {
  await page.getByTestId("wl-door").waitFor();
  if (isNew && await page.getByRole("button", { name: "Make a login" }).isVisible().catch(() => false)) await page.getByRole("button", { name: "Make a login" }).click();
  await page.locator("#wl-email").fill(page.email); await page.locator("#wl-password").fill(password); await page.locator(".auth-submit").click(); await settle(page);
  if (await page.getByTestId("wl-sent").isVisible().catch(() => false)) { await sql(`update auth.users set email_confirmed_at = now() where email = '${page.email}'`); await page.getByRole("button", { name: "Log in" }).click(); await login(page, false); }
}
const text = async (page) => { await settle(page); return page.locator("#main-content").innerText(); };
const press = async (page, name, exact = true) => { await page.getByRole("button", { name, exact }).click(); await settle(page); };
const card = (page, name) => page.getByRole("article", { name });

try {
  // The owner turns it on. (Only this local copy: the login is made here and put on the owner's list.)
  await sql("update public.link_switch set is_on = false where only_row");
  const boss = await person("boss"); await boss.goto(`${app}/link`); await login(boss, true); await sql(`insert into public.owner_users(auth_user_id) select id from auth.users where email = '${boss.email}'`);
  await boss.goto(`${app}/owner/web-link`); await boss.getByTestId("owner-link-switch").waitFor(); ok("it starts off", /Web Link is off/.test(await text(boss))); await look(boss, "plan-owner-empty");
  await press(boss, "Turn it on"); ok("turning on asks first", /anybody can sign up/.test(await text(boss)) && await sql("select is_on from public.link_switch") === "f"); await press(boss, "Yes, turn it on"); ok("it is on", /Web Link is on\n/.test(await text(boss)));

  // A company with no website signs up on a phone and asks.
  const buyer = await person("buyer", 390), name = `Harborline Builders ${stamp}`; await buyer.goto(`${app}/link`); await press(buyer, "Make a login"); ok("no website needed, says the door", /no website is needed/.test(await text(buyer))); await look(buyer, "plan-door-phone"); await login(buyer, false);
  await buyer.getByTestId("wl-start").waitFor(); await buyer.locator("#wl-s-company").fill(name); await buyer.locator("#wl-s-trade").fill("General contractor"); await buyer.locator("#wl-s-person").fill("Robin"); await press(buyer, "Set it up");
  ok("no Terium client was made", await sql(`select count(*) from public.clients where contact_email = '${buyer.email}'`) === "0");
  await buyer.getByRole("link", { name: "choose a plan" }).click(); await buyer.getByTestId("wl-choose").waitFor(); ok("the plan page has its own address", buyer.url().endsWith("/link/plan")); const first = await text(buyer); ok("it says where they stand and shows no price", /You don't run jobs of your own yet/.test(first) && !/\$|\d+ ?(dollars|USD)/.test(first)); await look(buyer, "plan-choose-phone");
  await press(buyer, "Ask for the price"); ok("nothing chosen", /Choose how many jobs/.test(await text(buyer))); await buyer.getByRole("radio", { name: /Another number/ }).check(); await buyer.locator("#wl-more").fill("0"); await press(buyer, "Ask for the price"); ok("zero is no number of jobs", /from 1 to 1000/.test(await text(buyer)));
  await buyer.getByRole("radio", { name: /Up to 10/ }).check(); await buyer.locator("#wl-note").fill("Two garages and a school, starting in spring"); await press(buyer, "Ask for the price"); await buyer.getByTestId("wl-asked").waitFor(); ok("asked", /You asked for 10 jobs/.test(await text(buyer))); await look(buyer, "plan-asked-phone");
  await press(buyer, "Change it"); ok("what was asked is still there", await buyer.getByRole("radio", { name: /Up to 10/ }).isChecked() && /school/.test(await buyer.locator("#wl-note").inputValue())); await buyer.getByRole("radio", { name: /Up to 3/ }).check();

  // The owner reads the ask of a moment ago while the company changes it.
  await boss.goto(`${app}/owner`); await boss.getByTestId("owner-link-waiting").waitFor(); ok("the owner's first page says somebody waits", /One company waits/.test(await boss.getByTestId("owner-link-waiting").innerText()));
  await boss.goto(`${app}/owner/web-link`); await card(boss, name).waitFor(); ok("the ask, and where to write", /10 jobs at the same time/.test(await card(boss, name).innerText()) && (await card(boss, name).innerText()).includes(buyer.email)); await look(boss, "plan-owner-ask");
  await press(buyer, "Ask for the price"); await buyer.getByTestId("wl-asked").waitFor();
  const answer = async (words, url, jobs) => { const c = card(boss, name); await c.getByLabel("Your answer, with the price").fill(words); await c.getByLabel(/Stripe payment link/).fill(url); if (jobs) await c.getByLabel("Jobs in your offer").fill(jobs); await c.getByRole("button", { name: "Send this answer" }).click(); await settle(boss); };
  await answer("", ""); ok("an empty answer is not sent", /Write an answer/.test(await text(boss))); await answer("An offer in words", "https://pay.example/x"); ok("only a Stripe link", /starts with https:\/\/buy\.stripe\.com/.test(await text(boss)));
  await answer("An offer in words", ""); ok("an answer never lands on another question", /changed or took back its question/.test(await text(boss)) && /3 jobs at the same time/.test(await card(boss, name).innerText()));
  await answer("Up to 3 jobs at the same time.\nThe price of this made-up offer stands here.", "https://buy.stripe.com/test_made1up2link"); ok("sent", /can read your answer now/.test(await text(boss)) && /Has your offer/.test(await card(boss, name).innerText()) && /test payment link/.test(await card(boss, name).innerText())); await look(boss, "plan-owner-offered");
  await boss.goto(`${app}/owner`); await settle(boss); ok("nobody waits on the first page now", !(await boss.getByTestId("owner-link-waiting").isVisible()));

  // The company reads it, goes to the payment page, and comes back.
  await buyer.goto(`${app}/link`); await buyer.getByTestId("wl-offer-here").waitFor(); ok("the list of jobs says there is an answer", true); await buyer.getByRole("link", { name: "look at your offer" }).click(); await buyer.getByTestId("wl-offer").waitFor(); await look(buyer, "plan-offer-phone");
  await buyer.context().route("https://buy.stripe.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>A made-up payment page</title><h1>Pay here</h1>" }));
  const [pay] = await Promise.all([buyer.context().waitForEvent("page"), buyer.getByTestId("wl-pay").click()]); await pay.waitForLoadState(); const to = new URL(pay.url()); const id = await sql(`select id from public.link_companies where name = '${name}'`);
  ok("the payment page learns which company pays", to.searchParams.get("client_reference_id") === `link-${id}` && to.searchParams.get("prefilled_email") === buyer.email, pay.url()); await pay.close();
  await settle(buyer); ok("the pay button steps aside", !(await buyer.getByTestId("wl-pay").isVisible()) && /Don't pay a second time/.test(await text(buyer))); await buyer.reload(); await buyer.getByTestId("wl-offer").waitFor(); ok("also after a reload", !(await buyer.getByTestId("wl-pay").isVisible())); await look(buyer, "plan-opened-phone");
  await press(buyer, "I did not finish paying"); ok("and comes back", await buyer.getByTestId("wl-pay").isVisible());
  await press(buyer, "I have paid"); await buyer.getByTestId("wl-paid").waitFor(); await look(buyer, "plan-paid-phone"); await buyer.goto(`${app}/link`); await settle(buyer); ok("saying it opens nothing", !(await buyer.getByRole("button", { name: "Start a job" }).isVisible()));

  // The owner checks and opens the jobs.
  await boss.goto(`${app}/owner/web-link`); await card(boss, name).waitFor(); ok("says they paid", /Says they paid/.test(await card(boss, name).innerText())); await look(boss, "plan-owner-paid"); await card(boss, name).getByRole("button", { name: "Money arrived: open 3 jobs" }).click(); ok("opening asks first", /Only if the money is really there/.test(await card(boss, name).innerText()));
  await card(boss, name).getByRole("button", { name: "The money is there, open the jobs" }).click(); await settle(boss); ok("off the waiting list, in the list of companies", !(await card(boss, name).isVisible()) && /can run 3 jobs now/.test(await text(boss)) && /plan since today/.test(await boss.getByTestId("owner-link-companies").innerText()));
  await buyer.goto(`${app}/link`); await press(buyer, "Start a job"); await buyer.locator("#wl-job-name").fill("Pier garage"); await buyer.getByTestId("wl-job-form").getByRole("button").first().click(); await buyer.getByTestId("wl-job").waitFor(); ok("the company runs its first job", /\/link\/job\//.test(buyer.url()));
  await buyer.goto(`${app}/link/plan`); await buyer.getByTestId("wl-choose").waitFor(); ok("the plan page counts", /You can run 3 jobs at the same time\. 1 is running now\./.test(await text(buyer))); await look(buyer, "plan-active-phone"); await buyer.getByRole("radio", { name: /Up to 3/ }).check(); await press(buyer, "Ask for the price"); ok("asking for what one has", /already run 3 jobs/.test(await text(buyer)));

  // Bigger, and then stopping.
  await buyer.getByRole("radio", { name: /Up to 10/ }).check(); await press(buyer, "Ask for the price"); await buyer.getByTestId("wl-asked").waitFor(); await boss.reload(); await card(boss, name).waitFor(); ok("the owner is warned about a second payment", /or they pay twice/.test(await card(boss, name).innerText())); await answer("Ten jobs, in words", "https://buy.stripe.com/test_made1up3link");
  await buyer.reload(); await buyer.getByTestId("wl-offer").waitFor(); ok("and the company reads that the old plan ends", /takes the place of your plan for 3 jobs/.test(await text(buyer))); await answerLate();
  async function answerLate() { await card(boss, name).getByRole("button", { name: "Change your answer" }).click(); await answer("Ten jobs, other words", "https://buy.stripe.com/test_made1up3link"); await press(buyer, "I have paid"); ok("nobody says yes to an offer that changed", /offer changed a moment ago/.test(await text(buyer)) && /other words/.test(await text(buyer))); }
  await press(buyer, "No, thank you"); await buyer.getByTestId("wl-choose").waitFor(); await press(buyer, "I want to stop"); ok("stopping says what happens", /You can't start a new one/.test(await text(buyer))); await look(buyer, "plan-stop-phone"); await press(buyer, "Yes, stop my plan"); await buyer.getByTestId("wl-stopping").waitFor(); await press(buyer, "Keep my plan after all"); ok("and can be taken back", !(await buyer.getByTestId("wl-stopping").isVisible()));
  await press(buyer, "I want to stop"); await press(buyer, "Yes, stop my plan"); await boss.reload(); await card(boss, name).waitFor(); ok("the owner sees it", /Wants to stop/.test(await card(boss, name).innerText())); await look(boss, "plan-owner-stop"); await card(boss, name).getByRole("button", { name: "End their plan" }).click(); await card(boss, name).getByRole("button", { name: "The payment is stopped, end the plan" }).click(); await settle(boss); ok("ended", /has ended/.test(await text(boss)));
  await buyer.goto(`${app}/link`); ok("the running job stays, a new one does not start", /Pier garage/.test(await text(buyer)) && /You have no plan now/.test(await text(buyer)) && !(await buyer.getByRole("button", { name: "Start a job" }).isVisible())); await look(buyer, "plan-ended-phone");

  // A number by hand, the search, and who may see what.
  await boss.locator("#wl-find").fill("HARBORLINE"); await press(boss, "Find"); await boss.getByRole("textbox", { name: `Jobs ${name} may run` }).fill("2"); await press(boss, `Save the number of jobs for ${name}`); ok("a number by hand", /can run 2 jobs now/.test(await text(boss)) && await sql(`select jobs_allowed from public.link_companies where id = '${id}'`) === "2"); await boss.setViewportSize({ width: 390, height: 844 }); await look(boss, "plan-owner-phone");
  await buyer.goto(`${app}/link/company`); await buyer.locator("#wl-p-name").fill("Mo"); await buyer.locator("#wl-p-mail").fill(`mate-${stamp}@synthetic.invalid`); await press(buyer, "Make an invitation link"); const link = await buyer.locator("#wl-invite-link").inputValue();
  const mate = await person("mate"); await mate.goto(link); await login(mate, true); await press(mate, "Join"); await mate.goto(`${app}/link/plan`); ok("a member sees no plan and no price", /Only a lead of/.test(await text(mate)) && !(await mate.getByRole("link", { name: "Your plan" }).isVisible())); await look(mate, "plan-member");
  await mate.goto(`${app}/owner/web-link`); await mate.waitForTimeout(1500); ok("the owner's page is closed to companies", !(await mate.getByTestId("owner-link-switch").isVisible()));
  await mate.goto(`${app}/link`); await boss.evaluate(() => localStorage.setItem("nxq-look", "light")); await boss.reload(); await boss.getByTestId("owner-link-switch").waitFor(); await look(boss, "plan-owner-light"); await buyer.evaluate(() => localStorage.setItem("nxq-look", "light")); await buyer.goto(`${app}/link/plan`); await buyer.getByTestId("wl-choose").waitFor(); await buyer.setViewportSize({ width: 1280, height: 900 }); await look(buyer, "plan-light");
  await press(boss, "Turn it off"); await press(boss, "Yes, turn it off"); await buyer.reload(); await buyer.getByTestId("wl-closed").waitFor(); ok("off locks everybody out", true); await press(boss, "Turn it on"); await press(boss, "Yes, turn it on");
} catch (error) { failures += 1; console.log(`FAIL  stopped: ${error.message.slice(0, 900)}`); if (out) for (const [n, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${out}/stop-${n}.png` }).catch(() => {}); }
ok("no errors in any browser", errors.length === 0, errors.slice(0, 5).join("\n      "));
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL PASSED"); process.exit(failures ? 1 : 0);
