// Browser check: what the business can do with a confirmed appointment (move it, note that somebody did not come), with and without draft 83. In-memory only, no network.
// Start the site first: npx vite --port 5199. SHOT=/some/folder saves pictures.
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond) => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}`); if (!cond) failures += 1; };
const browser = await chromium.launch();
const errors = [];
async function open(q, width = 390) {
  const page = await (await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "Europe/Berlin" })).newPage();
  page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/scripts/manual/harness/booking.html?view=owner&seed=1&reset=1&${q}`, { waitUntil: "networkidle" });
  await page.getByTestId("booking-appointments").waitFor();
  return page;
}
const shot = async (page, name) => { if (process.env.SHOT) await page.getByTestId("booking-appointments").screenshot({ path: `${process.env.SHOT}/${name}.png` }); };

let page = await open("appts=old");
let box = page.getByTestId("booking-appointments");
ok("before the database change: the list and Cancel, no new buttons", (await box.getByRole("button", { name: /Cancel the appointment/ }).count()) === 2 && (await box.getByRole("button", { name: /^(Move|Give a new time)|did not come/ }).count()) === 0 && (await page.getByTestId("booking-past").count()) === 0);

page = await open("appts=new&mail=1");
box = page.getByTestId("booking-appointments");
await shot(page, "booking-after");
ok("the appointment that already started asks how it went and cannot be cancelled any more", (await page.getByTestId("booking-past").getByRole("button", { name: /did not come/ }).count()) === 1 && (await page.getByTestId("booking-past").getByRole("button", { name: /Cancel/ }).count()) === 0);
await page.getByTestId("booking-past").getByRole("button", { name: /did not come/ }).click();
await page.getByText("Noted. They are not on your list").waitFor();
await page.getByTestId("booking-past").evaluate((el) => { el.open = true; });
ok("did not come is shown and can be undone", (await page.getByTestId("booking-visit").textContent()) === "They did not come." && (await box.getByRole("button", { name: /Undo/ }).count()) === 1);

await box.getByRole("button", { name: /^Move the appointment/ }).click();
const day = new Date(Date.now() + 6 * 86_400_000).toISOString().slice(0, 10);
await box.getByLabel("New day").fill("2020-01-01"); await box.getByRole("button", { name: "Move it" }).click();
ok("a day in the past is refused in plain words", /already passed/.test(await box.getByRole("alert").textContent()));
await box.getByLabel("New day").fill(day); await box.getByLabel("New start time").fill("14:30");
await shot(page, "booking-move");
await box.getByRole("button", { name: "Move it" }).click();
await page.getByText(/^Moved to .*2:30 PM.*email in about three minutes/).waitFor();
const moved = await page.evaluate(() => window.__owner.find((x) => x.moved).moved);
const inZone = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" }).format(new Date(moved));
ok("the time typed is the business's own time, not that of the device", inZone === "14:30" && (await page.getByTestId("booking-move").count()) === 0);
ok("nothing sticks out sideways on a phone", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

page = await open("appts=new&move=taken");
box = page.getByTestId("booking-appointments");
await box.getByRole("button", { name: /^Move the appointment/ }).click();
await box.getByLabel("New day").fill(day); await box.getByRole("button", { name: "Move it" }).click();
await page.getByText(/already taken by another confirmed appointment/).waitFor();
ok("a taken time says so and the form stays open", (await page.getByTestId("booking-move").count()) === 1);
ok("no page errors", errors.length === 0);
if (errors.length) console.log(errors);
await browser.close();
process.exit(failures ? 1 : 0);
