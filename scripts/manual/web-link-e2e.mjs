// Three made-up companies, a supplier and an inspector use Web Link in a real browser, against the local back end (scripts/manual/README.md): signing up, inviting, accepting, materials, crews, dates, the record.
// Draft 92 has to be in that database and switched on. The switch in src/lib/webLinkConfig.ts stays off in the code; this check turns it on only inside its own browsers.
// Start: OUT=/tmp/wl node scripts/manual/web-link-e2e.mjs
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
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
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
  if (isNew && await page.getByRole("button", { name: "Make a login" }).isVisible().catch(() => false)) await page.getByRole("button", { name: "Make a login" }).click();
  await page.locator("#wl-email").fill(page.email); await page.locator("#wl-password").fill(password); await page.locator(".auth-submit").click(); await settle(page);
  if (await page.getByTestId("wl-sent").isVisible().catch(() => false)) { await sql(`update auth.users set email_confirmed_at = now() where email = '${page.email}'`); await page.getByRole("button", { name: "Log in" }).click(); await login(page, false); }
}
async function join(page, link, fill) {
  await page.goto(link); await page.getByTestId("wl-door").waitFor(); ok(`${page.who}: the code is gone from the address`, !page.url().includes("invite")); await login(page, true);
  await page.getByTestId("wl-start").waitFor(); if (page.shot) await look(page, page.shot); await fill(); await page.getByRole("button", { name: /^Join/ }).click(); await settle(page);
}
async function invite(page, name, email, side, does = "") {
  await page.getByRole("button", { name: /^Invite (a company|your supplier)/ }).click(); await page.locator("#wl-inv-name").fill(name); await page.locator("#wl-inv-mail").fill(email); await page.locator("#wl-inv-does").fill(does);
  if (side) await page.getByRole("radio", { name: new RegExp(`^${side}`) }).check();
  await page.getByRole("button", { name: "Make an invitation link" }).click(); return page.locator("#wl-invite-link").inputValue();
}
const tab = async (page, name) => { await page.getByRole("navigation", { name: "Your tabs" }).getByRole("link", { name }).click(); await settle(page); };
const text = async (page) => { await settle(page); return page.locator("#main-content").innerText(); };
async function add(page, button, fields, submit) {
  await page.getByRole("button", { name: button }).click(); const form = page.locator("form.wl-form").first();
  if (fields["Where on site"] !== undefined) await form.getByRole("button", { name: /^More details/ }).click();
  for (const [label, value] of Object.entries(fields)) { const field = form.getByLabel(label, { exact: true }); if ((await field.evaluate((el) => el.tagName)) === "SELECT") await field.selectOption({ label: value }); else await field.fill(value); }
  await form.getByRole("button", { name: submit }).click(); await page.getByTestId("wl-said").waitFor(); await settle(page);
}

try {
  // The company that runs the job.
  const run = await person("run"); await run.goto(`${app}/link`); await look(run, "door"); await login(run, true);
  await run.getByTestId("wl-start").waitFor(); await look(run, "start-company"); await run.locator("#wl-s-company").fill("Bridgeway Builders"); await run.locator("#wl-s-trade").fill("General contractor"); await run.locator("#wl-s-person").fill("Rosa"); await run.getByRole("button", { name: "Set it up" }).click();
  ok("a new company has no jobs of its own yet", /To run jobs of your own/.test(await text(run))); ok("and no button that would be refused", !(await run.getByRole("button", { name: "Start a job" }).isVisible()));
  await sql("update public.link_companies set jobs_allowed = 2 where name = 'Bridgeway Builders'"); await run.reload(); await run.getByRole("button", { name: "Start a job" }).click();
  await run.locator("#wl-job-name").fill("Harbor Street parking garage"); await run.locator("#wl-job-place").fill("410 Harbor Street"); await run.locator("#wl-job-from").fill(day(-20)); await run.locator("#wl-job-to").fill(day(90)); await run.getByRole("button", { name: "Start this job" }).click();
  await run.getByTestId("wl-job").waitFor(); const jobUrl = run.url(); ok("the job opens by itself", /\/link\/job\/[0-9a-f-]{36}$/.test(jobUrl)); await look(run, "empty-today");
  await tab(run, "Materials"); await look(run, "empty-materials"); await tab(run, "Schedule"); await look(run, "empty-schedule"); await tab(run, "Companies");

  const pour = await person("pour"), steel = await person("steel", 390), truck = await person("truck", 390), city = await person("city"); pour.shot = "invited";
  const toPour = await invite(run, "Solid Pour Concrete", pour.email, "Partner", "Concrete"); await look(run, "invite-link");
  await join(pour, toPour, async () => { ok("the company name is filled in", await pour.locator("#wl-s-company").inputValue() === "Solid Pour Concrete"); await pour.locator("#wl-s-person").fill("Pat"); }); ok("a partner lands on the job", pour.url().startsWith(jobUrl), pour.url());
  await join(steel, await invite(run, "Northline Steel", steel.email, "Partner", "Rebar and steel"), () => steel.locator("#wl-s-person").fill("Sam"));
  await join(city, await invite(run, "City inspection office", city.email, "Looks only"), () => city.locator("#wl-s-person").fill("Casey"));
  await tab(pour, "Companies"); await join(truck, await invite(pour, "Ready Mix Supply", truck.email, ""), () => truck.locator("#wl-s-person").fill("Toni"));
  ok("a supplier lands on what it brings", /What you bring/.test(await text(truck)));

  // Used twice, and by somebody else.
  const extra = await person("extra"); await extra.goto(toPour); await login(extra, true); await extra.getByTestId("wl-bad-invite").waitFor(); ok("a used invitation says so", /already used/.test(await text(extra))); await look(extra, "bad-invite"); await extra.getByRole("button", { name: "Go on without it" }).click(); await extra.getByTestId("wl-start").waitFor();
  await extra.goto(jobUrl); ok("a stranger with the address of the job gets nothing", !/Harbor/.test(await text(extra)));

  // Materials.
  await tab(pour, "Materials"); await add(pour, "Add a material", { What: "Concrete for the second deck", "How much": "40 cubic yards", "Needed on site by": day(0), "Who brings it": "Ready Mix Supply", "Your own note": "Ask for the early truck", "What it costs you": "6200", "Where on site": "Gate 2" }, "Add this material");
  await add(pour, "Add a material", { What: "Form boards", "Needed on site by": day(-2), "Where it stands": "Ordered", "Promised for": day(1) }, "Add this material");
  await add(pour, "Add a material", { What: "Secret spare pump", "Who may see it": "Only our company" }, "Add this material");
  await tab(steel, "Materials"); await add(steel, "Add a material", { What: "Rebar bundles", "How much": "12 bundles", "Needed on site by": day(4), "Where it stands": "Ordered", "Promised for": day(6) }, "Add this material");
  await run.goto(`${jobUrl}/materials`); const seen = await text(run); ok("the job's runner sees the shared materials", /Concrete for the second deck/.test(seen) && /Rebar bundles/.test(seen)); ok("but no private line, note or cost", !/Secret spare pump|early truck|6200/.test(seen) && !/early truck|6200|Secret spare/.test(await run.content()));
  await look(run, "materials"); await look(steel, "materials-phone"); await look(pour, "materials-partner");
  await truck.reload(); ok("the supplier sees its one delivery and nothing else", /Concrete for the second deck/.test(await text(truck)) && !/Form boards|Rebar/.test(await text(truck)));
  await truck.getByRole("button", { name: /^We have the order/ }).click(); await settle(truck); await truck.getByRole("button", { name: /^It is on the way/ }).click(); await truck.getByLabel("Left from").fill("Plant 3"); await truck.getByLabel("Miles to the site").fill("18"); ok("the arrival works itself out", /\(estimate\)/.test(await text(truck))); await look(truck, "leaving-phone");
  await truck.getByRole("button", { name: /^It is on the way/ }).last().click(); await settle(truck); ok("a supplier can't say it has arrived", !(await truck.getByRole("button", { name: /^It is here/ }).isVisible())); await look(truck, "supplier-phone");
  // Two people at once: the page of Pour is older than what the truck just saved.
  await pour.getByRole("button", { name: "Change Concrete for the second deck" }).click(); await pour.getByLabel("How much", { exact: true }).fill("42 cubic yards"); await look(pour, "change-material"); await pour.locator("form.wl-form").getByRole("button", { name: "Save", exact: true }).click(); await settle(pour); ok("an old page does not write over newer news", /changed this a moment ago/.test(await text(pour))); ok("the news is there and the typing too", /On the way/.test(await text(pour)) && await pour.getByLabel("How much", { exact: true }).inputValue() === "42 cubic yards");
  await pour.locator("form.wl-form").getByRole("button", { name: "Save", exact: true }).click(); await pour.getByTestId("wl-said").waitFor(); ok("saving again keeps both", /42 cubic yards/.test(await text(pour)) && /18 miles/.test(await text(pour)));

  // Crews and dates.
  await tab(steel, "Companies"); await add(steel, "Add work", { "What gets done": "Tie the rebar", "How many people": "6", "First day on site": day(0), "Last day on site": day(3), "Where it stands": "Waiting", "Waits for": "Rebar bundles" }, "Add this work");
  await tab(pour, "Companies"); await add(pour, "Add work", { "What gets done": "Pour the second deck", "How many people": "9", "First day on site": day(5), "Last day on site": day(6) }, "Add this work"); await pour.getByRole("button", { name: "Change Solid Pour Concrete" }).click(); await pour.getByLabel("Who to call").fill("Pat"); await pour.getByLabel("Phone").fill("+1 555 0100"); await pour.getByRole("button", { name: "Save", exact: true }).click(); await settle(pour); await look(pour, "crews-partner");
  await run.goto(`${jobUrl}/schedule`); await add(run, "Add a date", { "What has to be done": "Deck inspection", "Due on": day(8) }, "Add this date"); await add(run, "Add a date", { "What has to be done": "Permit drawings", "Due on": day(-3) }, "Add this date"); await add(run, "Add a date", { "What has to be done": "Handover", "Due on": day(88), "Comes after": "Deck inspection" }, "Add this date");
  await look(run, "schedule"); await steel.goto(`${jobUrl}/schedule`); await look(steel, "schedule-phone"); await steel.goto(`${jobUrl}/companies`); ok("another partner does not learn who the supplier is", !/Ready Mix/.test(await text(steel))); await look(steel, "crews-phone");
  await run.goto(`${jobUrl}/companies`); ok("the runner sees every company", /Ready Mix Supply/.test(await text(run)) && /City inspection/.test(await text(run))); await look(run, "crews");
  await run.goto(jobUrl); const today = await text(run); ok("today: the concrete arrives", /Arriving today[\s\S]*Concrete for the second deck/.test(today)); ok("today: what is late comes first", /Look at this first[\s\S]*Form boards[\s\S]*Needed .* and not here yet/.test(today)); ok("today: who waits for what", /Northline Steel waits for Rebar bundles/.test(today)); await look(run, "today"); await steel.goto(jobUrl); await look(steel, "today-phone");
  await city.goto(jobUrl); const looks = await text(city); ok("the inspector sees the dates and no materials", /Deck inspection/.test(looks) && !/Concrete|Rebar|Solid Pour/.test(looks)); await look(city, "viewer"); await tab(city, "Schedule"); ok("and has no button that changes something", (await city.locator("#main-content button").allInnerTexts()).every((b) => /Refresh/.test(b)));
  // Running late: the truck says it, everybody it touches reads it, and it pushes the crews and the dates that wait for it.
  await steel.goto(`${jobUrl}/companies`); await add(steel, "Add work", { "What gets done": "Set the columns", "How many people": "4", "First day on site": day(7), "Last day on site": day(7), "Starts after": "Pour the second deck (Solid Pour Concrete)", "Has to be ready for": "Deck inspection" }, "Add this work");
  await pour.goto(`${jobUrl}/materials`); await add(pour, "Add a material", { What: "Second load of concrete", "How much": "30 cubic yards", "Needed on site by": day(5), "Where it stands": "Ordered", "Promised for": day(5), "Who brings it": "Ready Mix Supply" }, "Add this material"); await tab(pour, "Companies"); await pour.getByRole("button", { name: "Change Pour the second deck" }).click(); await pour.locator("form.wl-form").getByLabel("Waits for", { exact: true }).selectOption({ label: "Second load of concrete" }); await pour.locator("form.wl-form").getByRole("button", { name: "Save", exact: true }).click(); await pour.getByTestId("wl-said").waitFor();
  await truck.goto(`${jobUrl}/materials`); await truck.getByRole("button", { name: "Running late: Second load of concrete" }).click(); const lateForm = truck.getByTestId("wl-late-form"); await lateForm.getByRole("button", { name: "Tell everybody" }).click(); ok("it asks how much later first", /Pick how much later/.test(await text(truck)));
  await lateForm.getByRole("button", { name: "2 days" }).click(); ok("the new day is filled in", await lateForm.getByLabel("New day").inputValue() === day(7)); await lateForm.getByLabel("New day").fill(day(4)); await lateForm.getByRole("button", { name: "Tell everybody" }).click(); ok("an earlier day is not late", /not later than before/.test(await text(truck)));
  await lateForm.getByRole("button", { name: "2 days" }).click(); await lateForm.getByLabel("Why, in a few words").fill("The plant broke down"); await look(truck, "late-form-phone"); await lateForm.getByRole("button", { name: "Tell everybody" }).click(); await truck.getByTestId("wl-said").waitFor(); ok("the truck sees its own message", /You say: Second load of concrete is running late/.test(await text(truck)) && /Nobody has confirmed it yet/.test(await text(truck))); ok("and not what it holds up", !/Pour the second deck|Set the columns/.test(await text(truck))); await look(truck, "late-supplier-phone");
  await run.goto(`${app}/link`); await run.getByTestId("wl-job-late").waitFor(); ok("the list of jobs shows it", /1 running late/.test(await text(run))); await look(run, "late-jobs");
  await run.goto(jobUrl); const lateRun = await text(run); ok("the runner reads who, when and why", /Ready Mix Supply says: Second load of concrete is running late/.test(lateRun) && /The plant broke down/.test(lateRun)); ok("what it holds up, step by step", /Pour the second deck \(Solid Pour Concrete\): starts 2 days later/.test(lateRun) && /Set the columns \(Northline Steel\): starts 2 days later/.test(lateRun) && /Deck inspection.*: 1 day past its date/.test(lateRun), lateRun.slice(0, 1500)); ok("the next deadline says it may slip", /It could be 1 day late because of Second load of concrete/.test(lateRun)); await look(run, "late-today");
  await steel.goto(jobUrl); const lateSteel = await text(steel); ok("a partner further down reads it, without the name of the supplier", /A supplier says: Second load of concrete is running late/.test(lateSteel) && /For your company[\s\S]*Set the columns \(your company\): starts 2 days later/.test(lateSteel) && !/Ready Mix/.test(lateSteel), lateSteel.slice(0, 900)); await look(steel, "late-today-phone"); await steel.goto(`${jobUrl}/changes`); ok("nor in the record", /A supplier says that Second load of concrete is running late/.test(await text(steel)) && !/Ready Mix|Toni/.test(await steel.content()));
  await city.goto(jobUrl); ok("the inspector hears nothing about materials", !/concrete|running late/i.test(await text(city)));
  await steel.goto(jobUrl); await steel.getByRole("button", { name: /^Got it/ }).click(); await steel.getByTestId("wl-said").waitFor(); ok("Got it takes it off the top", !(await steel.getByTestId("wl-late").isVisible())); await truck.reload(); ok("the truck does not learn about companies it does not know", !/Northline/.test(await text(truck)));
  await run.getByRole("button", { name: /^Got it/ }).click(); await run.getByTestId("wl-said").waitFor(); await truck.reload(); ok("and sees who knows", /Confirmed by Bridgeway Builders/.test(await text(truck)));
  // Old page, newer news: nobody confirms what they have not read.
  await pour.goto(`${jobUrl}`); await settle(pour); await truck.getByRole("button", { name: "Running late: Second load of concrete" }).click(); await truck.getByRole("button", { name: "I don't know yet" }).click(); await truck.getByRole("button", { name: "Tell everybody" }).click(); await truck.getByTestId("wl-said").waitFor();
  await pour.getByRole("button", { name: /^Got it/ }).click(); await settle(pour); ok("newer news has to be read first", /There is newer news/.test(await text(pour)) && /The new day is not known yet/.test(await text(pour))); ok("nobody knows how long", /may have to wait/.test(await text(pour))); await look(pour, "late-open"); await pour.getByRole("button", { name: /^Got it/ }).click(); await pour.getByTestId("wl-said").waitFor();
  // A date that moves, seen by the one who only looks; a crew that needs longer.
  await run.goto(`${jobUrl}/schedule`); await run.getByRole("button", { name: "Running late: Deck inspection" }).click(); await run.getByTestId("wl-late-form").getByRole("button", { name: "1 week" }).click(); await run.getByLabel("Why, in a few words").fill("The city is full this week"); await look(run, "late-form"); await run.getByRole("button", { name: "Tell everybody" }).click(); await run.getByTestId("wl-said").waitFor(); await look(run, "late-schedule");
  await city.goto(jobUrl); const lateCity = await text(city); ok("the inspector reads that the date moved, with no button", /Deck inspection is running late/.test(lateCity) && /The city is full this week/.test(lateCity) && !(await city.getByRole("button", { name: /^Got it/ }).isVisible())); await look(city, "late-viewer");
  await steel.goto(`${jobUrl}/companies`); await steel.getByRole("button", { name: "Running late: Tie the rebar" }).click(); await steel.getByTestId("wl-late-form").getByRole("button", { name: "1 day", exact: true }).click(); ok("the whole block moves", await steel.getByLabel("New first day").inputValue() === day(1) && await steel.getByLabel("New last day").inputValue() === day(4)); await steel.getByRole("button", { name: "Tell everybody" }).click(); await steel.getByTestId("wl-said").waitFor(); await look(steel, "late-crews-phone"); await run.goto(`${jobUrl}/companies`); await look(run, "late-crews");
  // On the road it is about hours.
  await truck.getByRole("button", { name: "Running late: Concrete for the second deck" }).click(); await truck.getByRole("button", { name: "1 hour" }).click(); await look(truck, "late-road-phone"); await truck.getByRole("button", { name: "Tell everybody" }).click(); await truck.getByTestId("wl-said").waitFor(); await pour.goto(`${jobUrl}/materials`); ok("the new time is typed by a person, not an estimate", !/\(estimate\)/.test(await text(pour)) && /was \d+:\d\d/.test(await text(pour))); await look(pour, "late-materials");
  await run.goto(`${jobUrl}/materials`); await run.getByRole("button", { name: "It is here: Concrete for the second deck" }).click(); await run.getByTestId("wl-said").waitFor(); await tab(run, "Schedule"); await run.getByRole("button", { name: "It is done: Permit drawings" }).click(); await run.getByTestId("wl-said").waitFor();
  await run.getByRole("link", { name: "What changed" }).click(); await run.getByTestId("wl-changes").locator("ol").waitFor(); const record = await text(run); ok("nothing late is left at what is here", !/Concrete for the second deck is running late/.test(await run.getByTestId("wl-changes").locator("li").first().innerText())); ok("the record says who changed what", /Ready Mix Supply changed Concrete for the second deck/.test(record) && /Where it stands: On the way, was Ordered/.test(record)); ok("the record tells nothing private", !/Secret|early truck|6200/.test(record)); await look(run, "changes");
  await run.goBack(); await settle(run); ok("the back button works", /Dates that count/.test(await text(run)));

  // A line opened from "Look at this first", the company page, light colors.
  await run.goto(jobUrl); await run.getByTestId("wl-worries").getByRole("link").first().click(); await settle(run); ok("a worry leads to its line, ready to change", await run.getByTestId("wl-form-material").isVisible());
  await run.goto(`${app}/link/company`); await look(run, "company"); await run.locator("#wl-p-name").fill("Mo"); await run.locator("#wl-p-mail").fill(`mate-${stamp}@synthetic.invalid`); await run.getByRole("button", { name: "Make an invitation link" }).click(); const toMate = await run.locator("#wl-invite-link").inputValue();
  const mate = await person("mate"); await join(mate, toMate, async () => {}); ok("a colleague lands on the jobs of the company", /Harbor Street parking garage/.test(await text(mate))); await look(mate, "jobs"); await mate.goto(`${jobUrl}/companies`); ok("a member can't invite companies", !(await mate.getByRole("button", { name: /^Invite/ }).isVisible()));
  await mate.evaluate(() => localStorage.setItem("nxq-look", "light")); for (const [to, name] of [["", "light-today"], ["/materials", "light-materials"], ["/schedule", "light-schedule"], ["/companies", "light-crews"]]) { await mate.goto(jobUrl + to); await look(mate, name); }
  // The normal login page finds the way here, and a phone of 360 with endless names holds together.
  const door = await person("door", 360); await door.goto(`${app}/portal/login`); await door.locator("#email").fill(city.email); await door.locator("#password").fill(password); await door.keyboard.press("Enter"); await door.waitForURL(`${app}/link`); await settle(door); ok("the normal login page leads to Web Link", /Harbor Street/.test(await text(door)));
  await sql(`update public.link_materials set name = '${"Prestressedconcretegirderassembly".repeat(3)}', amount = '${"9".repeat(60)}', spot = '${"Northwestcornerbehindthetrailer".repeat(3)}' where name = 'Rebar bundles'`); await sql(`update public.link_seats set name = '${"Internationalconstructionholding".repeat(3)}' where name = 'Northline Steel'`);
  await pour.setViewportSize({ width: 360, height: 780 }); for (const part of ["", "/materials", "/companies", "/schedule", "/changes"]) { await pour.goto(jobUrl + part); await look(pour, `long${part.replace("/", "-")}`); }
  // Off the job.
  await run.goto(`${jobUrl}/companies`); await run.getByRole("button", { name: `Take ${"Internationalconstructionholding".repeat(3)} off the job` }).click(); await run.getByRole("button", { name: "Yes, take them off" }).click(); await run.getByTestId("wl-said").waitFor(); await steel.goto(jobUrl); await steel.getByTestId("wl-gone").waitFor(); ok("a company that is off the job is out at once", !/Harbor/.test(await text(steel))); await look(steel, "gone-phone");
  await sql("update public.link_switch set is_on = false where only_row"); await run.goto(`${app}/link`); await run.getByTestId("wl-closed").waitFor(); ok("the switch in the database closes it", true); await sql("update public.link_switch set is_on = true where only_row");
  // Without the switch in the code there is no page at all.
  const plain = await (await browser.newContext()).newPage(); await plain.goto(`${app}/link`); await settle(plain); ok("while it is off, the address is a page that does not exist", !/Web Link/.test(await plain.locator("body").innerText()));
} catch (error) { failures += 1; console.log(`FAIL  stopped: ${error.message.slice(0, 900)}`); if (out) for (const [n, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `${out}/stop-${n}.png` }).catch(() => {}); }
ok("no errors in any browser", errors.length === 0, errors.slice(0, 5).join("\n      "));
await browser.close();
console.log(failures ? `${failures} FAILED` : "ALL PASSED"); process.exit(failures ? 1 : 0);
