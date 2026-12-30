// Scratch end-to-end check of the Receptionist tab and the summary page in a real browser, with pretend calls (no database, no phone, no AI). First start the pretend app:
//   npx vite --config scripts/manual/harness/receptionist/vite.config.ts --port 5199 --host 127.0.0.1
// SHOTS=<folder> also saves pictures.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
const shots = process.env.SHOTS || "";
let failures = 0;
const ok = (name, cond) => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } };
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const errors = [];
async function open(address, width = 1200, extra = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: "America/New_York", deviceScaleFactor: shots ? 2 : 1, ...extra });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(base + address);
  await page.locator("h1").waitFor();
  return page;
}
const text = async (page, where = "main") => (await page.locator(where).first().innerText()).replace(/\s+/g, " ");
const saves = (page, name) => page.evaluate((n) => (window.__saves || []).filter((s) => s.name === n).map((s) => s.value), name);
const shot = async (page, name) => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: `${shots}/${name}.png`, fullPage: false }); } };
const tab = "/client/receptionist";
const part = (page, name) => page.getByRole("navigation", { name: "Receptionist" }).getByRole("link", { name }).click();

// ===== today and calls
let page = await open(tab);
await page.getByTestId("receptionist-call").first().waitFor();
ok("Today shows who is waiting, with the emergency marked and a call button", /Maya Torres Emergency/.test(await text(page)) && (await page.getByRole("link", { name: "Call (555) 010-0101" }).getAttribute("href")) === "tel:+15550100101");
ok("Today shows today's calendar and the pinned note", /Leak repair/.test(await text(page)) && /parts arrive Wednesday/.test(await text(page)));
await shot(page, "1-today");
await page.getByTestId("receptionist-call").first().getByRole("button", { name: "Mark as done" }).click();
await page.getByTestId("receptionist-notice").waitFor();
ok("a call marked as done leaves the waiting list", !/Maya Torres/.test(await text(page)) && (await saves(page, "done"))[0].id === "c1");
await part(page, "Calls");
await page.getByRole("button", { name: "Show older calls" }).waitFor();
ok("each part has its own address and the back button works", page.url().endsWith("?part=calls") && await (async () => { await page.goBack(); const one = await page.getByRole("heading", { name: "Waiting for you" }).count(); await page.goForward(); await page.getByRole("button", { name: "Show older calls" }).waitFor(); return one === 1; })());
await shot(page, "2-calls");
const before = await page.getByTestId("receptionist-call").count();
await page.getByRole("button", { name: "Show older calls" }).click();
await page.waitForFunction((n) => document.querySelectorAll('[data-testid="receptionist-call"]').length > n, before);
ok("older calls are added below, none twice", (await page.getByTestId("receptionist-call").count()) === 36);
await page.getByLabel("Search your calls").fill("jordan"); await page.getByRole("button", { name: "Search", exact: true }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-testid="receptionist-call"]').length === 1);
ok("search finds one caller", /Jordan Lee/.test(await text(page)));
await page.getByRole("button", { name: "Block this caller" }).click(); await page.getByRole("button", { name: "Unblock this caller" }).waitFor();
ok("blocking a caller can be undone right there", (await saves(page, "block")).length === 1);
await page.getByLabel("Search your calls").fill(""); await page.getByRole("button", { name: "Not answered" }).click();
await page.waitForFunction(() => document.querySelectorAll('[data-testid="receptionist-call"]').length === 1);
ok("spam shows as not answered", /Spam, not answered/.test(await text(page)));

// ===== calendar
await part(page, "Calendar"); await page.getByTestId("receptionist-week").waitFor();
ok("the week shows appointments, a waiting request and blocked time, in the business's own time zone", /waiting for your answer/.test(await text(page)) && /12:00 PM to 1:00 PM Lunch/.test(await text(page)) && /America\/Los Angeles/.test(await text(page)));
await shot(page, "3-calendar");
await page.getByRole("button", { name: "Week after" }).click();
await page.getByRole("button", { name: "Block time or add an event" }).click();
await page.getByLabel("What is it?").fill("Vacation"); await page.getByLabel("All day").check();
await page.getByLabel("Nobody can book this time").waitFor();
const day = await page.locator("#event-from").inputValue();
await page.getByTestId("receptionist-event-form").getByRole("button", { name: "Save" }).click();
await page.getByText("Nobody can book that time on your website").waitFor();
const saved = (await saves(page, "event"))[0];
ok("a day off is saved as midnight to midnight in the business's time zone, even from a device in New York", new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", dateStyle: "short", timeStyle: "short", hourCycle: "h23" }).format(new Date(saved.startsAtIso)).replace(/, /, " ") === `${day} 00:00` && saved.blocksBooking === true);
await page.getByRole("button", { name: /Vacation/ }).click();
await page.getByTestId("receptionist-event-form").getByRole("button", { name: "Delete", exact: true }).click(); await page.getByRole("button", { name: "Yes, delete it" }).click();
await page.getByText("Deleted.").waitFor();
ok("deleting asks once more, then it is gone", (await page.getByRole("button", { name: /Vacation/ }).count()) === 0);
await page.getByRole("button", { name: "Block time or add an event" }).click(); await page.locator("#event-to-time").fill("08:00"); await page.getByTestId("receptionist-event-form").getByRole("button", { name: "Save" }).click();
ok("a backwards time is refused on the page and nothing is sent", /after the start/.test(await page.getByTestId("event-problem").innerText()) && (await saves(page, "event")).length === 1);
await page.getByRole("button", { name: "Make my private link" }).click(); await page.getByLabel("Your private link").waitFor();
const first = await page.getByLabel("Your private link").inputValue(); await page.getByRole("button", { name: "Make a new link" }).click(); await page.getByText("The old one stopped working").waitFor();
ok("the private link is shown once and can be replaced", first !== await page.getByLabel("Your private link").inputValue());

await page.getByRole("button", { name: "This week" }).click(); await page.getByRole("button", { name: /Lena Ortiz/ }).waitFor();
ok("a wish from a call is on the calendar, marked as waiting, and can be opened", /Asked by phone: Lena Ortiz Call back to confirm/.test(await text(page)) && (await page.getByRole("button", { name: /Lena Ortiz/ }).count()) === 1);

// ===== the setup steps
page = await open(`${tab}?setup=new`); await page.getByTestId("receptionist-start").getByRole("button", { name: "Start" }).click();
const setup = page.getByTestId("receptionist-setup"); await setup.waitFor();
await shot(page, "7-setup-what");
await page.getByLabel(/Answer questions/).uncheck(); await page.getByRole("button", { name: "Save and go on" }).click(); await page.getByRole("heading", { name: "Your hours" }).waitFor();
ok("each step is saved on its own and nothing is finished yet", (await saves(page, "setup"))[0].purposes.join() === "bookings" && (await saves(page, "setup"))[0].done === false);
ok("the next step gets the focus, so a screen reader follows", await page.evaluate(() => document.activeElement?.id === "receptionist-setup-title"));
await page.getByLabel("Monday closes", { exact: true }).fill("08:00"); await page.getByRole("button", { name: "Save and go on" }).click();
ok("a closing time before the opening time is explained and not saved", /On Monday the closing time/.test(await page.getByTestId("setup-problem").innerText()) && (await saves(page, "setup")).length === 1);
await page.getByLabel("Monday closes", { exact: true }).fill("17:00"); await page.getByRole("button", { name: "Add a break on Tuesday" }).click(); await page.getByLabel("Saturday", { exact: true }).check();
await page.getByLabel("Your time zone").selectOption("America/Los_Angeles"); await page.getByLabel(/Ring a person even when/).uncheck();
await shot(page, "8-setup-hours");
await page.getByRole("button", { name: "Save and go on" }).click(); await page.getByRole("heading", { name: "What it says" }).waitFor();
const hours = (await saves(page, "setup"))[1];
ok("hours are saved as typed, with the break and the business's own time zone", hours.openHours.filter((h) => h.d === 2).map((h) => `${h.from}-${h.to}`).join() === "09:00-12:00,13:00-17:00" && hours.openHours.some((h) => h.d === 6) && !hours.openHours.some((h) => h.d === 0) && hours.timeZone === "America/Los_Angeles" && !hours.passOnWhenClosed);
await page.getByLabel(/What should it not talk about/).fill("Staff names\n\nstaff names\nComplaints"); await shot(page, "9-setup-says"); await page.getByRole("button", { name: "Save and go on" }).click();
await page.getByRole("heading", { name: "Your calendar" }).waitFor();
ok("the calendar step says there is nothing to connect", /with nothing to set up/.test(await text(page)));
await page.getByRole("button", { name: "Apple Calendar" }).click(); await page.getByLabel("Your private link").fill("webcal://p1-caldav.icloud.com/published/2/abc"); await page.getByRole("button", { name: "Connect with the link" }).click();
ok("no calendar is read before the box is ticked", /Tick the box first/.test(await page.getByTestId("connect-error").innerText()) && (await saves(page, "link")).length === 0);
await shot(page, "10-setup-calendar");
await page.getByLabel(/I may share this calendar/).check(); await page.getByRole("button", { name: "Connect with the link" }).click(); await page.getByTestId("connected-calendar").waitFor();
ok("a connected calendar says when it was read", /Apple Calendar is connected. Last read: just now/.test(await text(page)));
await page.getByRole("button", { name: "Save and go on" }).click(); await page.getByTestId("setup-summary").waitFor();
ok("the last step tells in plain words what callers get", /does not answer questions/.test(await text(page)) && /stays away from: staff names, Complaints/i.test(await text(page)) && /only while you are open/.test(await text(page)) && /does not turn it on/.test(await text(page)));
await shot(page, "11-setup-ready");
await page.getByRole("button", { name: "Finish" }).click(); await page.getByTestId("receptionist-status").waitFor();
ok("after finishing, the start card is gone", (await page.getByTestId("receptionist-start").count()) === 0 && (await saves(page, "setup")).at(-1).done === true);

// ===== another calendar, from the calendar page
page = await open(`${tab}?part=calendar&google=on`); await page.getByRole("button", { name: "Google Calendar" }).click();
await page.getByLabel("Your private link").fill("https://example.com/x.ics"); await page.getByLabel(/I may share/).check(); await page.getByRole("button", { name: "Connect with the link" }).click();
ok("a wrong link keeps what was typed and says what to do", /not a private calendar link/.test(await page.getByTestId("connect-error").innerText()) && (await page.getByLabel("Your private link").inputValue()) === "https://example.com/x.ics");
await shot(page, "12-connect-google");
page = await open(`${tab}?state=${"ab".repeat(32)}&code=pretend-code-1&scope=x`); await page.getByTestId("connect-notice").waitFor();
ok("back from Google it is connected once, the code is gone from the address, and the busy time shows without a title", (await saves(page, "finish")).length === 1 && page.url().endsWith("?part=calendar") && /Busy in Google No bookings/.test(await text(page)));
await page.getByRole("button", { name: "Disconnect" }).click(); await page.getByRole("button", { name: "Yes, disconnect it" }).click(); await page.getByText("its times are deleted here").waitFor();
ok("disconnecting asks once more and takes the busy times away", !/Busy in Google/.test(await text(page)));
page = await open(`${tab}?state=${"ab".repeat(32)}&error=access_denied`); await page.getByTestId("connect-error").waitFor(); ok("stopping at Google is no drama", /nothing was connected/.test(await text(page)));
page = await open(tab); await part(page, "Calendar"); await page.getByTestId("receptionist-week").waitFor();

// ===== notes
await part(page, "Notes"); await page.getByLabel("New note").fill("Order <b>boxes</b>"); await page.getByRole("button", { name: "Save note" }).click(); await page.getByText("Order <b>boxes</b>").waitFor();
ok("a note is saved and shown as plain words", (await page.locator(".receptionist-note-body b").count()) === 0);
await page.getByTestId("receptionist-note").filter({ hasText: "opening hours" }).getByRole("button", { name: "Pin" }).click(); await page.getByText("Pinned.").waitFor();
ok("a pinned note moves to the top", (await page.getByTestId("receptionist-note").allInnerTexts()).slice(0, 2).some((t) => /opening hours/.test(t)));
await shot(page, "4-notes");

// ===== settings
await part(page, "Usage and settings"); await page.getByLabel(/Your business number/).fill("(555) 010-0900"); await page.getByRole("button", { name: "Save my settings" }).click();
ok("a hand-off number that is the business number is refused in plain words, nothing is sent", /round in circles/.test(await page.getByTestId("receptionist-problems").innerText()) && (await saves(page, "options")).length === 0);
await page.getByLabel(/Your business number/).fill("(555) 010-0800"); await page.getByLabel("Email", { exact: true }).check(); await page.getByLabel(/Stop after this many minutes/).fill("150"); await page.getByRole("button", { name: "Save my settings" }).click(); await page.getByText("Your details are updated").waitFor();
ok("settings are saved together and the usage bar follows the own limit", (await saves(page, "options"))[0].askFor.includes("email") && /128 of 150 minutes/.test(await text(page)));
await shot(page, "5-settings");
await page.getByLabel(/business name the assistant says/).fill("Half typed"); await page.getByLabel("Turn the phone assistant on").uncheck(); await page.getByText("Your phone assistant is off.", { exact: false }).first().waitFor();
ok("switching off saves only the switch and keeps what is being typed", (await saves(page, "save")).at(-1).greetingName === null && (await page.getByLabel(/business name the assistant says/).inputValue()) === "Half typed");

// ===== summary
page = await open("/client/summary"); await page.getByTestId("summary-sheet").waitFor();
await page.getByRole("button", { name: "Seven days" }).click(); await page.getByText("$1,529.50").waitFor();
ok("a week adds up, and going later than today is not offered", await page.getByRole("button", { name: "Later" }).isDisabled());
await shot(page, "6-summary");
const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download for a spreadsheet" }).click()]);
const csv = fs.readFileSync(await download.path(), "utf8");
ok("the download holds every item, also the ones behind Show all", /^summary-.*\.csv$/.test(download.suggestedFilename()) && /Candle number 14/.test(csv) && /Calls answered/.test(csv));
await page.emulateMedia({ media: "print" });
ok("the printed page has no buttons, bar or date picker", (await page.locator("main button:visible, .portal-bar:visible, #summary-day:visible").count()) === 0);
if (shots) await page.pdf({ path: `${shots}/summary.pdf` });

// ===== trouble
page = await open(`${tab}?gw=down`); await page.getByTestId("receptionist-load-error").waitFor();
ok("when nothing can be read the page says so without technical words", !/relation|exist/.test(await text(page)));
page = await open(`${tab}?gw=fail&part=notes`); await page.getByLabel("New note").fill("Keep me"); await page.getByRole("button", { name: "Save note" }).click(); await page.getByTestId("receptionist-error").waitFor();
ok("a save that fails keeps what was typed", (await page.getByLabel("New note").inputValue()) === "Keep me" && !/duplicate key/.test(await text(page)));
page = await open(`${tab}?gw=none`); ok("switched off: one calm sentence and nothing else", /not switched on for your account yet/.test(await text(page)));
page = await open("/client/summary?gw=none"); ok("switched off: the summary says so too", /not ready for your account yet/.test(await text(page)));
page = await open(`${tab}?empty=1`); await page.getByText("Nothing is waiting").waitFor(); ok("a brand new business sees calm empty words", /Nothing today/.test(await text(page)));

// ===== phone and small screens
for (const width of [360, 390, 820]) for (const address of [tab, `${tab}?part=calls`, `${tab}?part=calendar`, `${tab}?part=notes`, `${tab}?part=settings`, `${tab}?part=setup`, "/client/summary"]) {
  page = await open(address, width); await page.locator(address === "/client/summary" ? '[data-testid="summary-sheet"]' : ".panel").first().waitFor(); await page.waitForTimeout(150);
  const small = await page.evaluate(() => [...document.querySelectorAll("main button, main a.icon-btn, main .receptionist-item")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 43.5; }).map((el) => el.textContent));
  const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  if (small.length || sideways) ok(`${address} at ${width}: fits and buttons are big enough (${small.join("|")}${sideways ? " sideways" : ""})`, false);
  if (width === 390) await shot(page, `phone-${address.split(/[=/]/).pop()}`);
  await page.context().close();
}
ok("every part fits at 360, 390 and 820 wide with buttons a thumb can hit", failures === 0);
ok("no errors in the browser", errors.length === 0); if (errors.length) console.log([...new Set(errors)].slice(0, 5));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll receptionist browser checks passed.");
process.exit(failures ? 1 : 0);
