// Opens every page as one kind of person and presses every button on it, also the ones that only show up after another press, with every form filled in first. For finding what nobody
// thought of: a script error, a button that does nothing, a database refusal, words only a programmer understands. It works on the local copy of the back end ONLY (it presses "Delete" too).
//
//   start harness/local-stack.mjs and the site against it (see README.md), make some clients, then:
//   WHO=visitor|client|owner|staff EMAIL=... PASSWORD=... node scripts/manual/press-everything.mjs [only pages with this in the address]      OUT=<folder> keeps a picture per finding
//   PAGES="/store/x,/book/y" adds or replaces pages (replaces with ONLY=1). WIDTH=390 for a phone. DRAFTS=1 when the drafts are on.
// What clicking alone does not find:  TROUBLE=offline (the connection is gone at the moment of the press) or TROUBLE=error (the server answers 500): does the page say so, and does the button come back? (OPENING=1: only open the pages)
//   TWICE=1 presses twice in the same moment: is anything sent twice?   ODD=1 types very long names, emoji, quotes, code and other alphabets.
// It reports, a person judges: a refusal in plain words can be exactly right.
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
let pw; try { pw = require("playwright"); } catch { pw = createRequire(import.meta.url)("playwright"); }
const app = process.env.BASE_URL || "http://127.0.0.1:5199", api = process.env.STACK_URL || "http://127.0.0.1:54321", who = process.env.WHO || "visitor", out = process.env.OUT; if (out) fs.mkdirSync(out, { recursive: true });
for (const place of [app, api]) if (!/^http:\/\/(127\.0\.0\.1|localhost)(:|$)/.test(place)) throw new Error("Only for the copy on this computer.");
const source = fs.readFileSync("src/App.tsx", "utf8"); const paths = [...source.matchAll(/path === "(\/[^"]*)"/g)].map((match) => match[1]);
const mine = { owner: (p) => p.startsWith("/owner"), client: (p) => p.startsWith("/client"), staff: (p) => p.startsWith("/client"), visitor: (p) => !/^\/(owner|client)/.test(p) }[who];
const extra = (process.env.PAGES || "").split(",").filter(Boolean); const only = process.argv[2] || "";
const pages = (process.env.ONLY ? extra : [...new Set([...paths.filter(mine), ...extra])]).filter((p) => p !== "/index.html" && p.includes(only));
const HARSH = /delete|remove|close (my|the|this)|cancel|deactivate|archive|suspend|end |stop|refund|log ?out|sign ?out|reject|decline|reset|leave|disconnect|undo/i;
const TECH = /violates|constraint|PGRST|null value|undefined|\[object|\bNaN\b|syntax error|(column|function|table|relation|type|role) .{0,80}does not exist|relation "|permission denied|JSON object|stack depth|TypeError|Unexpected token|duplicate key|invalid input|schema cache|rpc|42\d{3}/i;

const browser = await pw.chromium.launch(); const context = await browser.newContext({ viewport: { width: Number(process.env.WIDTH || 1280), height: 900 }, acceptDownloads: true, permissions: ["clipboard-read", "clipboard-write"] });
context.setDefaultTimeout(6000); await context.addInitScript(() => { localStorage.setItem("nxq-client-portal-tutorial-v2-complete", "true"); });
// Switched-off features can be opened for the walk: SWITCHES="webLinkOn,contactEditOn". The files on disk stay as they are.
const switches = [...new Set([...(process.env.SWITCHES || "").split(",").filter(Boolean), ...(who === "staff" ? ["staffLoginsOn"] : [])])];
for (const name of switches) {
  const file = fs.readdirSync("src/lib").find((f) => new RegExp(`export const ${name}\\b[^=]*= false`).test(fs.readFileSync(`src/lib/${f}`, "utf8"))); if (!file) throw new Error(`No switch called ${name}.`);
  await context.route(`**/src/lib/${file}*`, async (r) => { const real = await r.fetch(); let text = await real.text(); for (const one of switches) text = text.replace(new RegExp(`(export const ${one}\\s*=\\s*)false`), "$1true"); await r.fulfill({ response: real, body: text }); });
}
const drafts = process.env.DRAFTS === "1" ? "" : fs.readdirSync("docs/drafts/migrations").filter((f) => f.endsWith(".sql")).map((f) => fs.readFileSync(`docs/drafts/migrations/${f}`, "utf8")).join("\n"); // a function that only a draft has is missing on purpose
const expected = (url, text) => (/"PGRST202"/.test(text) && drafts.includes(url.split("?")[0].split("/").at(-1))) || /^https:\/\/rdap\./.test(url);
let page, log = [], pressed = 0; const found = new Map(), links = new Map(), common = new Set(), shots = [];
const note = (kind, where, what) => { const key = `${kind} ${where.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#")} :: ${what}`.slice(0, 700); if (!found.has(key)) { found.set(key, 1); console.log(key); if (out) shots.push(page.screenshot({ path: `${out}/${String(found.size).padStart(3, "0")}.png` }).catch(() => {})); } };
async function fresh() {
  page = await context.newPage();
  page.on("pageerror", (e) => log.push(["SCRIPT ERROR", e.message.slice(0, 300)]));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) log.push(["CONSOLE", m.text().slice(0, 300)]); });
  page.on("dialog", (d) => { log.push(["dialog", d.message().slice(0, 160)]); void (d.type() === "prompt" ? d.accept("Because it is a test") : d.accept()).catch(() => {}); });
  page.on("request", (r) => { if (r.url().startsWith(api) && r.method() === "POST" && !/\/rpc\/(get_|list_|current_client_[a-z_]*(page|map|status|journey|look|overview)$)/.test(r.url().split("?")[0])) log.push(["write", `${r.url().slice(api.length).split("?")[0]} ${(r.postData() || "").slice(0, 160)}`]); if (r.url().startsWith(api)) log.push(["asked", r.url().slice(api.length, api.length + 90)]); });
  page.on("response", async (r) => { if (r.status() >= 400 && !r.url().includes("/@vite")) { const text = await r.text().catch(() => ""); if (/"PGRST303"/.test(text) || expected(r.url(), text)) return; log.push([`HTTP ${r.status()}`, `${r.request().method()} ${r.url().replace(api, "").replace(app, "").split("?")[0]} ${text.slice(0, 260)}`]); } });
  page.on("popup", (p) => { log.push(["popup", p.url()]); void p.close().catch(() => {}); }); page.on("download", (d) => { log.push(["download", d.suggestedFilename()]); });
}
const trouble = process.env.TROUBLE || "", twice = process.env.TWICE === "1", odd = process.env.ODD === "1"; let broken = false;
if (trouble) await context.route(`${api}/**`, (r) => { if (!broken || r.request().method() === "OPTIONS" || r.request().url().includes("/owner_users?")) return r.fallback(); return trouble === "offline" ? r.abort("internetdisconnected") : r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, contentType: "application/json", body: JSON.stringify({ code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null }) }); });
const nasty = ["O'Brien & Söhne \"Best\" <b>Shop</b> 🛠️🧁", "株式会社テスト שלום مرحبا Ünïcödé", "x".repeat(300), "'); drop table clients; -- {{name}} ${1+1} %s \\", "Averyveryverylongwordwithoutanyspaceatall".repeat(6)]; let turn = 0;
const settle = async (ms = 350) => { await page.waitForLoadState("networkidle", { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(ms); };
const visit = async (to) => { await Promise.all(shots.splice(0)); await page.goto(app + to, { waitUntil: "domcontentloaded" }).catch((e) => log.push(["CONSOLE", `could not open: ${e.message.slice(0, 120)}`])); await settle(); };
// Every pressable thing gets a number and a name that stays the same when the page is opened again.
const controls = () => page.evaluate(() => {
  const seen = {}; const list = [];
  for (const el of document.querySelectorAll("button, [role=button], [role=tab], [role=menuitem], [role=switch], summary, input[type=submit], input[type=button]")) {
    if (el.disabled || el.getAttribute("aria-disabled") === "true" || !el.checkVisibility({ visibilityProperty: true, opacityProperty: false }) || el.closest("[inert]")) continue; const box = el.getBoundingClientRect(); if (!box.width || !box.height) continue;
    const name = (el.getAttribute("aria-label") || el.innerText || el.value || el.title || "").replace(/\s+/g, " ").trim().slice(0, 70); const base = `${name}|${el.dataset.testid || ""}`; seen[base] = (seen[base] || 0) + 1; const key = `${base}|${seen[base]}`; el.dataset.press = key;
    list.push({ key, name, frame: Boolean(el.closest("header, footer, nav, .portal-bar")), times: seen[base], submit: el.type === "submit" });
  }
  for (const [n, el] of [...document.querySelectorAll("input[type=file]")].entries()) { const label = el.closest("label") || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el; if (el.disabled || !label.checkVisibility()) continue; const name = `Choose a file: ${(label.innerText || el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 50)}`; el.dataset.press = `${name}|${n}`; list.push({ key: el.dataset.press, name, frame: false, times: 1 }); }
  return list;
});
const words = () => page.evaluate(() => document.body.innerText).catch(() => "");
const state = () => page.evaluate(() => `${location.href}|${document.body.innerHTML.length}|${[...document.body.innerText].reduce((sum, ch) => (sum * 31 + ch.codePointAt(0)) | 0, 7)}|${document.activeElement?.id}|${window.scrollY}|${[...document.querySelectorAll("input,select,textarea")].map((e) => (e.type === "checkbox" || e.type === "radio" ? e.checked : e.value)).join(",").slice(0, 3000)}`).catch(() => "gone");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const testFile = (accept) => /csv|sheet|text/.test(accept) ? { name: "list.csv", mimeType: "text/csv", buffer: Buffer.from("name,price\nBlue mug,12.50\n") } : { name: "photo.png", mimeType: "image/png", buffer: png };
async function fill(key) { // the form around the button, or the box it sits in
  const boxes = await page.evaluate((key) => {
    const button = [...document.querySelectorAll("[data-press]")].find((el) => el.dataset.press === key); if (!button) return []; const around = button.form || button.closest("form, dialog, [role=dialog], fieldset, article, section, li") || document.body;
    return [...around.querySelectorAll("input, select, textarea")].filter((el) => !el.disabled && !el.readOnly && (el.type === "file" || el.checkVisibility())).slice(0, 60).map((el, n) => { el.dataset.fill = String(n); return { n, tag: el.tagName, type: el.type, value: el.value, checked: el.checked, min: el.min, max: el.max, step: el.step, minLength: el.minLength, maxLength: el.maxLength, accept: el.accept, pattern: el.pattern, required: el.required, name: `${el.id} ${el.name} ${el.placeholder} ${el.getAttribute("aria-label") || ""} ${el.labels?.[0]?.innerText || ""}`.toLowerCase().slice(0, 200), options: el.tagName === "SELECT" ? [...el.options].map((o) => [o.value, o.disabled]) : [] }; });
  }, key).catch(() => []);
  for (const box of boxes) {
    const at = page.locator(`[data-fill="${box.n}"]`).first(); const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
    try {
      if (box.tag === "SELECT") { if (!box.value) { const pick = box.options.find(([value, off]) => value && !off); if (pick) await at.selectOption(pick[0]); } continue; }
      if (box.type === "file") { await at.setInputFiles(testFile(box.accept)); continue; }
      if (box.type === "checkbox") { if (box.required && !box.checked) await at.check({ force: true }); continue; }
      if (["radio", "range", "color", "hidden", "submit", "button"].includes(box.type) || box.value) continue;
      let value = "A short note for the test"; const n = box.name;
      if (box.type === "email" || /e-?mail/.test(n)) value = `press${pressed}@synthetic.invalid`; else if (box.type === "tel" || /phone/.test(n)) value = "(512) 555-0142"; else if (box.type === "url" || /https?:|website address|\blink\b|\burl\b/.test(n)) value = "https://example.com/page";
      else if (box.type === "number" || /price|amount|quantity|how many|cost/.test(n)) value = String(Math.max(Number(box.min) || 1, Math.min(Number(box.max) || 12, 12))); else if (box.type === "date") value = box.min && box.min > day(3) ? box.min : day(3); else if (box.type === "time") value = "10:00"; else if (box.type === "datetime-local") value = `${day(3)}T10:00`; else if (box.type === "month") value = day(3).slice(0, 7);
      else if (box.type === "password") value = process.env.PASSWORD || "walk-password-1"; else if (/zip|postal/.test(n)) value = "78701"; else if (/state/.test(n)) value = "TX"; else if (/domain/.test(n)) value = "press-test-shop.com"; else if (box.type === "search" || /search|find/.test(n)) value = "mug"; else if (/name/.test(n)) value = "Test Name"; else if (/code/.test(n)) value = "ABC123"; else if (/color/.test(n)) value = "#336699";
      if (odd && !["email", "tel", "url", "number", "date", "time", "datetime-local", "month", "password"].includes(box.type) && !/e-?mail|phone|https?:|website address|\blink\b|\burl\b|price|amount|quantity|how many|cost|zip|postal|domain|color/.test(n)) value = nasty[(turn += 1) % nasty.length];
      if (box.minLength > value.length) value = value.padEnd(box.minLength + 4, " and more words"); if (box.maxLength > 0) value = value.slice(0, box.maxLength); await at.fill(value, { timeout: 1500 });
    } catch { /* it went away while typing */ }
  }
}
function read(where, plain) { // what came out of the last step
  for (const [kind, what] of log.splice(0)) { if (/^(SCRIPT ERROR|CONSOLE|HTTP)/.test(kind)) note(kind, where, what); }
  const odd = plain.split("\n").find((line) => TECH.test(line) && line.length < 400); if (odd) note("ODD WORDS", where, odd.trim().slice(0, 220));
  if (/something went wrong|this page could not|unexpected error/i.test(plain)) note("WENT WRONG", where, plain.split("\n").find((line) => /something went wrong|this page could not|unexpected error/i.test(line)).slice(0, 200));
}
// The press could not reach the server. Good: a sentence that says so, and a button that can be pressed again.
async function afterTrouble(where, before) {
  await page.waitForTimeout(trouble === "offline" ? 1500 : 500); const asked = log.filter(([kind]) => kind === "asked").map(([, what]) => what.split("?")[0]); for (const [kind, what] of log) if (kind === "SCRIPT ERROR") note(kind, where, what); if (!asked.length) return;
  const old = new Set(before.split("\n")); const fresh = (await words()).split("\n").map((line) => line.trim()).filter((line) => line && !old.has(line));
  if (fresh.some((line) => /\w+ing(\.\.\.|…)/.test(line))) note("STILL BUSY", where, `${asked[0]} :: ${fresh.find((line) => /\w+ing(\.\.\.|…)/.test(line)).slice(0, 120)}`);
  if (!fresh.some((line) => /could ?n[o']t|can ?n[o']t|unable|failed|try again|unavailable|no connection|connection|offline|did not|didn't|not saved|problem|is down/i.test(line))) note("SAYS NOTHING", where, `${asked.slice(0, 2).join(" ")} :: ${fresh.slice(0, 3).join(" / ").slice(0, 200)}`);
  const tech = fresh.find((line) => TECH.test(line) || /canceling statement|failed to fetch|XX000|FunctionsHttp|non-2xx/i.test(line)); if (tech) note("ODD WORDS", where, tech.slice(0, 200));
}
async function press(path, trail) { // opens the page, repeats the way there, presses the last one; returns what is new afterwards
  await visit(path); log = []; let before = [];
  for (const [n, key] of trail.entries()) {
    before = await controls(); if (!before.some((one) => one.key === key)) return null; const last = n === trail.length - 1; if (!key.startsWith("Choose a file: ")) await fill(key); await controls(); const was = await state(); const wasWords = last && trouble ? await words() : ""; if (last) log = [];
    const button = page.locator(`[data-press="${key.replace(/(["\\])/g, "\\$1")}"]`).first();
    try { if (key.startsWith("Choose a file: ")) await button.setInputFiles(testFile(await button.getAttribute("accept") || "")); else if (last && twice) await button.evaluate(async (el) => { el.click(); await new Promise((r) => setTimeout(r, 0)); el.click(); }); else { if (last) broken = Boolean(trouble); await button.click({ timeout: 4000 }); } } catch (error) { if (last) note("CAN'T PRESS", `${path} > ${trail.map((k) => k.split("|")[0]).join(" > ")}`, error.message.split("\n").filter((line) => /intercepts|not visible|outside|Timeout/.test(line)).slice(0, 2).join(" ").trim().slice(0, 260)); return null; }
    await settle(last ? 450 : 250);
    if (last && trouble) { await afterTrouble(`${path} > ${trail.map((k) => k.split("|")[0]).join(" > ")}`, wasWords); pressed += 1; broken = false; log = []; if (trail.length > 1) return []; await visit(path); for (const step of trail) { await controls(); await page.locator(`[data-press="${step.replace(/(["\\])/g, "\\$1")}"]`).first().click({ timeout: 4000 }).catch(() => {}); await settle(250); } const names = new Set(before.map((one) => one.key)); return new URL(page.url()).pathname === path.split("?")[0] ? (await controls()).filter((one) => !names.has(one.key)) : []; }
    if (last && twice) { const sent = log.filter(([kind, what]) => kind === "write").map(([, what]) => what); for (const what of new Set(sent)) if (sent.filter((one) => one === what).length > 1) note("SENT TWICE", `${path} > ${trail.map((k) => k.split("|")[0]).join(" > ")}`, what); }
    if (last) { pressed += 1; const where = `${path} > ${trail.map((k) => k.split("|")[0]).join(" > ")}`; const did = log.some(([kind]) => /asked|dialog|popup|download|HTTP/.test(kind)) || (await state()) !== was; const plain = await words(); if (!did && !(await page.evaluate(() => navigator.clipboard.readText()).catch(() => ""))) note("DOES NOTHING", where, ""); read(where, plain); await page.evaluate(() => navigator.clipboard.writeText("")).catch(() => {}); }
  }
  if (new URL(page.url()).pathname !== path.split("?")[0]) return []; const names = new Set(before.map((one) => one.key)); return (await controls()).filter((one) => !names.has(one.key));
}

await fresh();
if (process.env.EMAIL) { await visit("/portal/login"); await page.locator("input[type=email]").fill(process.env.EMAIL); await page.locator("input[type=password]").first().fill(process.env.PASSWORD); await page.keyboard.press("Enter"); await page.waitForURL((url) => !url.pathname.startsWith("/portal"), { timeout: 15000 }); await settle(); }
// The pages themselves, opened while nothing answers. Reading is tried again by itself for about ten seconds, so each page gets its time, eight at once.
async function openInTrouble(path) {
  const tab = await context.newPage(); let asked = 0; tab.on("request", (r) => { if (r.url().startsWith(api)) asked += 1; }); tab.on("pageerror", (e) => note("SCRIPT ERROR", `${path} (opening)`, e.message.slice(0, 300)));
  const text = () => tab.evaluate(() => (document.querySelector("main") || document.body).innerText).catch(() => ""); const busy = (all) => all.split("\n").find((line) => /\b(loading|checking|looking|opening|verifying)\b.*(\.\.\.|…)/i.test(line));
  await tab.goto(app + path, { waitUntil: "domcontentloaded" }).catch(() => {}); await tab.waitForTimeout(2500); let plain = await text(); for (let n = 0; n < 50 && busy(plain); n += 1) { await tab.waitForTimeout(500); plain = await text(); }
  if (asked && new URL(tab.url()).pathname === path.split("?")[0]) {
    if (busy(plain)) note("STILL BUSY", `${path} (opening)`, busy(plain).slice(0, 120)); const tech = plain.split("\n").find((line) => TECH.test(line) || /canceling statement|failed to fetch|XX000|FunctionsHttp|non-2xx/i.test(line)); if (tech) note("ODD WORDS", `${path} (opening)`, tech.slice(0, 200));
    if (!/could ?n[o']t|can ?n[o']t|unable|failed|try again|unavailable|no connection|offline|not be verified|problem/i.test(plain)) note("SAYS NOTHING", `${path} (opening)`, plain.replace(/\s+/g, " ").slice(-260));
    const saves = await tab.evaluate(() => [...document.querySelectorAll("main button")].filter((b) => !b.disabled && b.checkVisibility() && /save|send|create|set up|publish|submit/i.test(b.innerText)).map((b) => b.innerText.trim().slice(0, 40))).catch(() => []); if (saves.length) note("FORM WITHOUT ITS DATA", `${path} (opening)`, saves.join(" / ")); // a save would write over what could not be read
  }
  await tab.close();
}
if (trouble) { broken = true; const left = [...pages]; await Promise.all(Array.from({ length: 8 }, async () => { while (left.length) await openInTrouble(left.shift()); })); broken = false; console.log("     opening done"); if (process.env.OPENING) { process.exit(0); } }
const later = [];
for (const path of pages) {
  await visit(path); const plain = await words();
  if (who === "staff" && new URL(page.url()).pathname !== path) { log = []; console.log(`     ${path} is closed to this role`); continue; } // sent home, as it should be
  read(path, plain); if (plain.trim().length < 40) note("EMPTY PAGE", path, plain.trim());
  const landed = new URL(page.url()).pathname; if (landed !== path.split("?")[0]) { console.log(`     ${path} goes to ${landed}`); if (who !== "visitor") continue; }
  for (const href of await page.evaluate(() => [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")))) if (!links.has(href)) links.set(href, path);
  const list = (await controls()).filter((one) => !one.frame || !common.has(one.key)); for (const one of list) if (one.frame) common.add(one.key);
  const kinds = {}; const todo = list.filter((one) => { const same = one.name.replace(/\d+/g, "#"); kinds[same] = (kinds[same] || 0) + 1; return kinds[same] <= 2; }).map((one) => [one]); // the same button on every row: twice is enough
  const done = new Set();
  while (todo.length) {
    const way = todo.shift(), last = way.at(-1); if (done.has(last.key)) continue; done.add(last.key); if (done.size > 90) { note("TOO MANY", path, ""); break; }
    if (HARSH.test(last.name)) { later.push([path, way]); continue; }
    try { const fresh = await press(path, way.map((one) => one.key)); if (fresh && way.length < 3) for (const one of fresh.slice(0, 14)) if (!done.has(one.key)) todo.push([...way, one]); } catch (error) { note("STOPPED", `${path} > ${last.name}`, error.message.slice(0, 200)); await page.close().catch(() => {}); await fresh(); }
  }
  console.log(`     ${path} ${done.size} buttons`);
}
console.log(`     now the ${later.length} that end or remove something`);
for (const [path, way] of later.sort((a, b) => Number(/log ?out|sign ?out/i.test(a[1].at(-1).name)) - Number(/log ?out|sign ?out/i.test(b[1].at(-1).name)))) { try { const fresh = await press(path, way.map((one) => one.key)); if (fresh && way.length < 3) for (const one of fresh.slice(0, 6)) await press(path, [...way, one].map((step) => step.key)); } catch (error) { note("STOPPED", `${path} > ${way.at(-1).name}`, error.message.slice(0, 200)); } }
const wrong = []; for (const [href, from] of links) { if (!href.startsWith("/") || href.startsWith("//")) continue; const path = href.split(/[?#]/)[0]; if (paths.includes(path) || /^\/(store|book|examples|brand|link)\b/.test(path) || fs.existsSync(`public${path}`)) continue; wrong.push(`${href} on ${from}`); } for (const one of wrong) note("LINK TO NOWHERE", one, "");
console.log(`DONE ${who} ${process.env.EMAIL || ""}: ${pages.length} pages, ${pressed} presses, ${found.size} findings`); await browser.close();
