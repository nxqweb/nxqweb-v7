// Offline checks for the visitor "manage my booking" rules (src/lib/bookingManageRules.ts, draft 31). Pure rules only.
import assert from "node:assert/strict";
import { cleanBookingCode, cleanBookingEmail, parseLookup, friendlyManageError } from "../src/lib/bookingManageRules.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
ok("a code is accepted in any case with stray spaces", () => { assert.equal(cleanBookingCode(" book-abcdef123456 "), "BOOK-ABCDEF123456"); assert.equal(cleanBookingCode("BOOK- ABCDEF 123456"), "BOOK-ABCDEF123456"); });
ok("short, long, wrong-prefix, symbol and empty codes are refused", () => { for (const v of ["BOOK-ABC", "BOOK-ABCDEF1234567", "XXXX-ABCDEF123456", "BOOK-ABCDEF12345!", "", null, undefined, "BOOK-RECEIVED"]) assert.equal(cleanBookingCode(v), null, String(v)); });
ok("emails: normal ones pass, junk fails", () => { assert.equal(cleanBookingEmail(" pat@example.com "), "pat@example.com"); for (const v of ["pat", "pat@", "@x.com", "a b@x.com", "<a>@x.com", "", null, "a@b", `${"x".repeat(250)}@x.com`]) assert.equal(cleanBookingEmail(v), null, String(v)); });
ok("a not-found or junk answer is {found:false}", () => { for (const v of [null, undefined, {}, { found: false }, "x", 3, { found: "true" }, { found: true, starts_at: "not a date" }, { found: true }]) assert.deepEqual(parseLookup(v), { found: false }); });
ok("a good answer is read and nothing else is kept", () => {
  const r = parseLookup({ found: true, service: "Haircut", starts_at: "2027-01-05T18:00:00Z", timezone: "America/Los_Angeles", status_label: "Confirmed", can_cancel: true, contact_email: "leak@x.com", metadata: { a: 1 } });
  assert.deepEqual(r, { found: true, service: "Haircut", startsAt: "2027-01-05T18:00:00Z", timezone: "America/Los_Angeles", statusLabel: "Confirmed", canCancel: true });
});
ok("can_cancel is true only when the server says exactly true", () => { for (const v of ["true", 1, null, undefined]) assert.equal(parseLookup({ found: true, starts_at: "2027-01-05T18:00:00Z", can_cancel: v }).canCancel, false); });
ok("server refusals have plain words", () => {
  assert.match(friendlyManageError("We could not find that booking. Check the code and the email you used."), /Check the code and the email/);
  assert.match(friendlyManageError("This booking cannot be cancelled here. Please contact the business."), /contact the business/);
  assert.match(friendlyManageError("This booking has already started. Please contact the business."), /already started/);
  assert.match(friendlyManageError("boom"), /could not be done/); assert.match(friendlyManageError(null), /could not be done/);
});
console.log(`booking manage rules: ${n} checks passed`);
