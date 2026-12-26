// Real-browser check of the upload safety screens (migration 334) against a MOCKED Supabase: product pictures, logo card, the client's file list and the owner's caught files.
// SHOT=dir saves screenshots. Needs the dev server (see scripts/manual/README.md).
import { createRequire } from "node:module";
const require = createRequire(process.env.PW_FROM || "/node-tools/node_modules/");
const { chromium } = require("playwright");
const base = process.env.BASE_URL || "http://127.0.0.1:5199";
let failures = 0;
const ok = (name, cond, extra = "") => { if (cond) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name} ${extra}`); } };
const user = { id: "00000000-0000-0000-0000-000000000001", aud: "authenticated", role: "authenticated", email: "client@example.com", app_metadata: {}, user_metadata: {} };
const session = { access_token: "mock.jwt.token", refresh_token: "mock-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 86400 * 30, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const C = "11111111-1111-4111-8111-111111111111", P = "33333333-3333-4333-8333-333333333333", F = (n) => `2222222${n}-2222-4222-8222-222222222222`;
const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGM8UaHBgA0wYRWlkwQA1NoBdHHKCoYAAAAASUVORK5CYII=", "base64");
const publicUrl = (name) => `https://mock.supabase.co/storage/v1/object/public/commerce-product-images/${C}/${P}/${name}.png`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/opt/pw-browsers/chromium" }).catch(() => chromium.launch());
const pageErrors = [];

async function open(path, { rpc = {}, functions = {}, tables = {}, width = 390 }) {
  const calls = [];
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([s]) => { localStorage.setItem("sb-mock-auth-token", JSON.stringify(s)); }, [session]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("dialog", (d) => { calls.push({ fn: "confirm", body: d.message() }); void d.accept(); });
  await page.route("**/{rest,auth,storage,functions}/v1/**", async (route) => {
    const request = route.request(), url = request.url();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.includes("/object/public/")) return route.fulfill({ status: 200, contentType: "image/png", headers: cors, body: pixel });
    let data = {}, status = 200;
    if (url.includes("/auth/")) data = url.includes("/user") ? user : {};
    else if (url.includes("/storage/")) { calls.push({ fn: `storage ${request.method()}`, body: decodeURIComponent(url.split("/v1/")[1]) }); data = { Key: "x", Id: "y" }; }
    else if (url.includes("/functions/")) { const fn = url.split("/functions/v1/")[1]; const body = JSON.parse(request.postData() || "{}"); calls.push({ fn, body }); const answer = typeof functions[fn] === "function" ? await functions[fn](body) : functions[fn]; data = answer ?? { ok: true }; }
    else if (url.includes("/rpc/")) {
      const fn = url.split("/rpc/")[1].split("?")[0], body = JSON.parse(request.postData() || "{}");
      calls.push({ fn, body });
      const answer = typeof rpc[fn] === "function" ? rpc[fn](body) : rpc[fn];
      if (answer?.status && answer.body) { status = answer.status; data = answer.body; } else data = answer ?? (/_page$|^owner_list_/.test(fn) ? [] : {});
    } else {
      const table = url.split("/rest/v1/")[1].split("?")[0], one = (request.headers().accept || "").includes("pgrst.object");
      const found = tables[table] ?? (table === "owner_users" ? [{ id: "o1", auth_user_id: user.id }] : table === "clients" ? [{ id: C, business_name: "Glow Candles", status: "active", billing_status: "active", auth_user_id: user.id }] : []);
      data = one ? found[0] ?? {} : found;
    }
    await route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(data) });
  });
  await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  const shot = async (name) => { if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${name}.png`, fullPage: true }); };
  return { page, calls, shot, done: () => ctx.close() };
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const upload = { nxq_authorize_storage_upload: { ok: true, ticket_id: "t1" }, nxq_complete_storage_upload_ticket: { ok: true } };
const row = (n, state, name, more = {}) => ({ file_id: F(n), purpose: "product", state, file_name: name, public_url: null, created_at: new Date().toISOString(), delayed: false, ...more });

const run = {
  async productPictures() {
    const images = [publicUrl("first")], waiting = [row(3, "caught", "beach.png"), row(4, "unusable", "notes.jpg")];
    let sent = 0;
    const t = await open("/client/commerce/images", {
      rpc: { ...upload, get_my_commerce_catalog: { products: [{ id: P, name: "Candle", status: "active" }] }, get_my_commerce_product_images: () => ({ client_id: C, product_id: P, image_urls: [...images] }),
        current_client_register_store_photo: () => ({ ok: true, file_id: F((sent += 1)), state: "checking" }), list_my_store_photos: () => waiting, hide_my_store_photo_notice: (body) => { waiting.splice(waiting.findIndex((item) => item.file_id === body.target_file_id), 1); return { ok: true }; },
        save_my_commerce_product_images: (body) => { images.splice(0, images.length, ...body.image_urls_payload); return { ok: true }; } },
      functions: { "check-my-upload": (body) => { if (body.client_file_id === F(1)) { images.push(publicUrl("second")); return { ok: true, state: "live" }; } waiting.unshift(row(2, "checking", "two.png")); return { ok: true, state: "waiting" }; } },
      tables: { commerce_products: [{ id: P, name: "Candle", status: "active" }] },
    });
    const input = t.page.locator('input[type="file"]').first();
    await input.waitFor({ state: "attached", timeout: 8000 });
    ok("a blocked and an unusable picture are explained", (await t.page.getByText("We blocked this file").count()) === 1 && (await t.page.getByText("This picture could not be used").count()) === 1);
    await input.setInputFiles([{ name: "one.png", mimeType: "image/png", buffer: pixel }, { name: "two.png", mimeType: "image/png", buffer: pixel }]);
    await t.page.getByText("1 picture added.").waitFor({ timeout: 8000 });
    const puts = t.calls.filter((call) => call.fn === "storage POST").map((call) => call.body);
    ok("both files went to the private folder only", puts.length === 2 && puts.every((path) => path.startsWith(`object/client-files/${C}/store-photos/`)), puts.join());
    ok("the picture that passed is shown, the other one is listed as being checked", (await t.page.locator('img[alt^="Product photo"]').count()) === 2 && (await t.page.getByText("Being checked", { exact: true }).count()) === 1);
    ok("the page itself never saved a picture into the store", !t.calls.some((call) => call.fn === "save_my_commerce_product_images"));
    await t.shot("product-pictures");
    images.push(publicUrl("late")); // passed its check while the page was open
    await t.page.getByRole("button", { name: "Remove" }).first().click();
    await t.page.waitForTimeout(500);
    ok("removing one picture keeps the one that arrived meanwhile", images.join() === [publicUrl("second"), publicUrl("late")].join(), images.join());
    await t.page.getByRole("button", { name: "Got it" }).first().click();
    await t.page.waitForTimeout(300);
    ok("Got it puts the message away", (await t.page.getByText("We blocked this file").count()) === 0);
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.done();
  },
  async clientFiles() {
    const file = (n, name, scan, quarantine, error = null) => ({ id: F(n), client_id: C, bucket_id: "client-files", storage_path: `${C}/${name}`, file_name: name, file_type: "image/jpeg", file_size: 300000, status: "uploaded", uploaded_at: new Date().toISOString(), expires_at: null, scan_status: scan, quarantine_status: quarantine, scan_last_error: error, scanned_at: null, findings: {} });
    const t = await open("/client/files", { rpc: { current_client_file_page: [file(1, "shop.jpg", "clean", "released"), file(2, "bad.jpg", "infected", "quarantined"), file(3, "new.jpg", "pending", "restricted"), file(4, "slow.jpg", "error", "restricted", "no answer")] } });
    await t.page.getByText("shop.jpg").waitFor({ timeout: 8000 });
    ok("Open and Download exist for the one safe file only", (await t.page.getByRole("button", { name: "Open" }).count()) === 1 && (await t.page.getByRole("button", { name: "Download" }).count()) === 1);
    ok("the other files say why they are closed", (await t.page.getByText("Blocked", { exact: true }).count()) === 1 && (await t.page.getByText("Being checked", { exact: true }).count()) === 2);
    ok("phone width: nothing sticks out", await noSideScroll(t.page));
    await t.shot("client-files");
    await t.done();
  },
  async ownerFiles() {
    const base = { client_id: C, business_name: "Glow Candles", file_type: "image/jpeg", file_size: 1000, uploaded_at: "2026-12-24T18:00:00Z", caught_at: "2026-12-24T18:01:00Z", removed: false, names: [], reasons: [], product_name: null, caught_from_client: 3 };
    const caught = [{ ...base, file_id: F(1), file_name: "candle-red.jpg", why: "virus", names: ["Pretend.Test.File"], meant_for: "product", product_name: "Red candle" }, { ...base, file_id: F(2), file_name: "price-list.txt", why: "instructions", reasons: ["tells an AI to drop its instructions"], meant_for: "file", caught_from_client: 1 }, { ...base, file_id: F(5), file_name: "old.jpg", why: "virus", names: ["Pretend.Test.File"], meant_for: "logo", removed: true }];
    const listed = (n, name) => ({ id: F(n), client_id: C, bucket_id: "client-files", storage_path: `${C}/${name}`, file_name: name, file_type: "image/jpeg", file_size: 250000, status: "uploaded", uploaded_at: "2026-12-24T18:00:00Z", expires_at: null });
    for (const width of [390, 1280]) {
      const t = await open("/owner/files", { width, rpc: { owner_caught_files: () => ({ caught, not_answering: 1 }), owner_retry_file_checks: { ok: true, queued: 1 } }, functions: { "remove-locked-file": (body) => { caught.find((item) => item.file_id === body.client_file_id).removed = true; return { ok: true, removed: true }; } },
        tables: { client_files: [listed(1, "candle-red.jpg"), listed(3, "shop-front.jpg"), listed(4, "just-sent.jpg")], client_file_security_scans: [{ client_file_id: F(1), status: "infected", quarantine_status: "quarantined" }, { client_file_id: F(3), status: "clean", quarantine_status: "released", scanned_at: "2026-12-24T18:01:00Z" }, { client_file_id: F(4), status: "pending", quarantine_status: "restricted" }] } });
      const section = t.page.getByTestId("caught-files");
      await section.waitFor({ timeout: 8000 });
      ok(`${width}: the caught files have no Open, no Download and no link`, (await section.getByRole("button", { name: /open|download/i }).count()) === 0 && (await section.locator("a").count()) === 0);
      ok(`${width}: the list below opens only the file that passed, and a caught file is not listed twice`, (await t.page.getByRole("button", { name: "Open", exact: true }).count()) === 1 && (await t.page.getByRole("button", { name: "Download", exact: true }).count()) === 1 && (await t.page.getByText("candle-red.jpg").count()) <= 1);
      ok(`${width}: nothing sticks out`, await noSideScroll(t.page));
      await t.shot(`owner-files-${width}`);
      if (width === 390) {
        await section.getByRole("button", { name: "Remove it for good" }).first().click();
        await t.page.getByText("Removed for good.").waitFor({ timeout: 5000 });
        ok("removing asks first, then the server removes it", t.calls.some((call) => call.fn === "confirm" && /cannot come back/.test(call.body)) && t.calls.some((call) => call.fn === "remove-locked-file" && call.body.client_file_id === F(1)) && !t.calls.some((call) => call.fn === "storage DELETE"));
        await section.getByRole("button", { name: "Check again" }).click();
        await t.page.getByText("The check starts again").waitFor({ timeout: 5000 });
        ok("Check again starts the waiting checks", t.calls.some((call) => call.fn === "owner_retry_file_checks"));
      }
      await t.done();
    }
    const old = await open("/owner/files", { rpc: { owner_caught_files: { status: 404, body: { code: "PGRST202", message: "Could not find the function" } } }, tables: { client_files: [listed(1, "candle-red.jpg")], client_file_security_scans: [{ client_file_id: F(1), status: "infected", quarantine_status: "quarantined" }] } });
    await old.page.getByText("candle-red.jpg").waitFor({ timeout: 8000 });
    ok("before the database part is there, a caught file is still listed as locked, without Open or Download", (await old.page.getByText("Caught by the safety check").count()) === 1 && (await old.page.getByRole("button", { name: /^(open|download)$/i }).count()) === 0);
    await old.done();
  },
  async logo() {
    const t = await open("/client/commerce/live", { rpc: { ...upload, get_my_store_media: { has_storefront: true, client_id: C, logo: null, background: null, background_overlay: 0, owner_logo: false }, current_client_register_store_photo: { ok: true, file_id: F(1), state: "checking" }, list_my_store_photos: [] }, functions: { "check-my-upload": { ok: true, state: "live" } } });
    const card = t.page.getByTestId("store-media-logo");
    await card.waitFor({ timeout: 8000 });
    const big = Buffer.from(await t.page.evaluate(() => { const c = document.createElement("canvas"); c.width = 1200; c.height = 400; c.getContext("2d").fillRect(100, 100, 900, 200); return c.toDataURL("image/png").split(",")[1]; }), "base64");
    await card.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: big });
    await card.locator('input[type="checkbox"]').first().waitFor({ timeout: 5000 });
    for (const box of await card.locator('input[type="checkbox"]').all()) await box.check();
    await card.getByRole("button", { name: "Save logo" }).click();
    await t.page.getByText("Your logo passed the safety check").waitFor({ timeout: 8000 });
    ok("a logo goes through the check and the card says so", t.calls.some((call) => call.fn === "storage POST" && call.body.startsWith("object/client-files/")) && !t.calls.some((call) => call.fn === "storage POST" && /commerce-website-content/.test(call.body)));
    await t.shot("logo");
    await t.done();
  },
};
for (const [name, work] of Object.entries(run)) if (!process.env.ONLY || process.env.ONLY === name) await work().catch((error) => ok(`${name} ran to its end`, false, error.message.split("\n")[0]));
ok("no page crashed", pageErrors.length === 0, pageErrors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll upload safety screen checks passed.");
process.exit(failures ? 1 : 0);
