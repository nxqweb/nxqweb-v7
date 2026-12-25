// Offline checks for what a visitor sees right after a booking request (audit P0, 2026-12-21): summary, request code, honest next steps, status check.
// Pure rules from src/lib/bookingConfirmation.ts plus source checks on the page. No network, no email, no secrets.
import assert from "node:assert/strict";
import fs from "node:fs";
import { bookingConfirmation, formatRequestedTime } from "../src/lib/bookingConfirmation.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
const base = { businessName: "Sam's Cuts", serviceName: "Haircut", startIso: "2027-01-05T18:00:00Z", timeZone: "America/Los_Angeles", email: "pat@example.com", canCheckOnline: true };

ok("the summary names the service, the time in the business's zone and the person", () => {
  const c = bookingConfirmation({ ...base, personName: "Alex" });
  assert.deepEqual(c.summary.map((r) => r.label), ["What", "When you asked for", "With"]);
  assert.equal(c.summary[0].value, "Haircut"); assert.equal(c.summary[2].value, "Alex");
  assert.match(c.summary[1].value, /America\/Los Angeles|Los Angeles time/); assert.match(c.summary[1].value, /10:00/);
});
ok("no person picked reads as Anyone available", () => assert.equal(bookingConfirmation(base).summary[2].value, "Anyone available"));
ok("with an email and the check offered: three steps, status check pre-filled", () => {
  const c = bookingConfirmation(base);
  assert.equal(c.checkEmail, "pat@example.com"); assert.equal(c.nextSteps.length, 3);
  assert.match(c.nextSteps[0], /not a confirmed appointment yet/); assert.match(c.nextSteps[1], /Confirmed or Not accepted/); assert.match(c.nextSteps[2], /cancel/i);
});
ok("phone only: no status check is promised and the visitor is told why", () => {
  const c = bookingConfirmation({ ...base, email: "" });
  assert.equal(c.checkEmail, null); assert.equal(c.nextSteps.length, 2); assert.match(c.nextSteps[1], /did not leave an email/);
});
ok("no check offered on this page: no status promise at all", () => {
  const c = bookingConfirmation({ ...base, canCheckOnline: false });
  assert.equal(c.checkEmail, null); assert.ok(!c.nextSteps.some((s) => /status|Check it/.test(s)));
});
ok("it never claims an email was sent", () => {
  const c = bookingConfirmation(base);
  assert.match(c.noEmailNote, /No confirmation email is sent yet/);
  assert.ok(![...c.nextSteps, c.noEmailNote].some((s) => /we (emailed|sent you)|check your inbox|was emailed/i.test(s)));
});
ok("an email is only promised when the business sends them and the visitor left an address", () => {
  assert.match(bookingConfirmation({ ...base, emailsAnswers: true }).noEmailNote, /^You get an email when .+ answers/);
  assert.match(bookingConfirmation({ ...base, emailsAnswers: true, email: "" }).noEmailNote, /No confirmation email/);
});
ok("a bad time or zone never crashes the summary", () => {
  assert.equal(formatRequestedTime("not a date", "UTC"), "");
  assert.match(formatRequestedTime(base.startIso, "Not/AZone"), /\(UTC\)$/);
  assert.equal(bookingConfirmation({ ...base, startIso: "x" }).summary.length, 2);
});
ok("the page shows the summary, the code with a copy button, the next steps and a Check my status button", () => {
  const page = fs.readFileSync("src/pages/PublicBooking.tsx", "utf8");
  assert.match(page, /data-testid="booking-summary"/); assert.match(page, /data-testid="booking-code"/); assert.match(page, /Copy code/);
  assert.match(page, /data-testid="booking-next-steps"/); assert.match(page, /Check my status/);
  assert.match(page, /<BookingManage api=\{gateway\.manage\} slug=\{slug\} prefill=\{checkNow\} \/>/);
});
ok("the check card opens pre-filled and looks the request up once per button press", () => {
  const card = fs.readFileSync("src/components/BookingManage.tsx", "utf8");
  assert.match(card, /setCode\(prefill\.code\); setEmail\(prefill\.email\); setOpen\(true\);/);
  assert.match(card, /void find\(prefill\.code, prefill\.email\)/); assert.match(card, /\}, \[prefill\?\.nonce\]\);/);
});
console.log(`\nAll ${n} booking confirmation checks passed.`);
