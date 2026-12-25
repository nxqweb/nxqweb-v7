// Offline checks for the smaller gaps of the client walkthrough (2026-12-25): the client's own data copy, booking emails, a look before going online, terms at signup.
import assert from "node:assert/strict";
import fs from "node:fs";
import { customerHearsIt } from "../src/lib/bookingEmails.ts";
import { signupTermsData, signupTermsProblem, termsVersion } from "../src/lib/signupTerms.ts";
import { roundsLine, siteLookFromRow, siteLookSettingsFromRow } from "../src/lib/firstLook.ts";
import { copyLine, dataFile, dataPage, fieldText } from "../src/lib/myData.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
const read = (file) => fs.readFileSync(file, "utf8");
const files = ["supabase/migrations", "docs/drafts/migrations"].flatMap((dir) => fs.readdirSync(dir).map((name) => `${dir}/${name}`));
const sqlOf = (name) => read(files.find((file) => new RegExp(`\\d_${name}\\.sql$`).test(file)));

const copy = {
  business: "Ann & <b>Co</b>", madeAt: "2026-12-25T20:00:00Z", missing: [],
  parts: [
    { title: "Inquiries", about: "From your form.", rows: [{ created_at: "2026-12-01T10:00:00+00:00", contact_name: "<script>alert(1)</script>", message: "\" onload=\"x", contact_phone: null }] },
    { title: "Orders", about: "None yet.", rows: [] },
  ],
};
ok("data copy: what a stranger typed can never run in the page", () => {
  const page = dataPage(copy, "Terium");
  assert.doesNotMatch(page, /<script|<b>Co|" onload="/); assert.match(page, /&lt;script&gt;alert\(1\)/);
  assert.match(page, /default-src 'none'/); assert.doesNotMatch(page, /https?:\/\//);
});
ok("data copy: empty parts and empty fields are left out, unread parts are named", () => {
  const page = dataPage(copy, "Terium");
  assert.doesNotMatch(page, /Orders|Contact phone/); assert.doesNotMatch(page, /could not be read/);
  assert.match(dataPage({ ...copy, missing: ["Orders"] }, "Terium"), /could not be read this time: Orders/);
  assert.match(dataPage({ ...copy, parts: [{ ...copy.parts[0], more: true }] }, "Terium"), /Only the newest ones/);
  assert.deepEqual(Object.keys(JSON.parse(dataFile(copy))), ["business", "made_at", "not_read", "inquiries"]);
  assert.equal(copyLine(copy), "Your copy is ready: 1 record in 1 part.");
});
ok("data copy: values read like words", () => {
  assert.equal(fieldText(true), "Yes"); assert.equal(fieldText({ a_b: 1, c: null, d: ["x", "y"] }), "A b: 1\nD: x\ny"); assert.equal(fieldText("2026-12"), "2026-12"); assert.equal(fieldText(0), "0");
});
ok("data copy: every query names its client and no internal field", () => {
  const reader = read("src/lib/myDataReader.ts");
  const queries = [...reader.matchAll(/db\.from\("([a-z_]+)"\)\.select\("([a-z_0-9,]+)"\)(\.eq\("client_id", id\)|\.eq\("auth_user_id", user\))?/g)];
  assert.ok(queries.length >= 23); assert.equal(queries.length, [...reader.matchAll(/db\.from\(/g)].length);
  for (const [, table, columns, filter] of queries) { assert.ok(filter, `${table} has no client filter`); assert.doesNotMatch(columns, /last_error|metadata|automation|ai_|lead_score|risk|owner_notes|auth_user/, table); }
  assert.doesNotMatch(reader, /\.insert\(|\.update\(|fetch\(|localStorage/);
});

ok("booking emails: the business is only told that a customer hears it when that is true", () => {
  assert.equal(customerHearsIt({ on: true, working: true }, "a@b.co"), true);
  for (const [emails, address] of [[null, "a@b.co"], [{ on: true, working: false }, "a@b.co"], [{ on: false, working: true }, "a@b.co"], [{ on: true, working: true }, " "]]) assert.equal(customerHearsIt(emails, address), false);
  assert.match(read("supabase/functions/dispatch-notifications/index.ts"), /email_on: emailCopiesEnabled/);
});
ok("booking emails: every template the database makes is one the sender knows", () => {
  const sql = sqlOf("booking_customer_emails"); const sender = read("supabase/functions/_shared/notification-email.ts");
  for (const answer of ["confirmed", "declined", "cancelled"]) assert.ok(sql.includes(`'${answer}'`) && sender.includes(answer));
  assert.doesNotMatch(sql.match(/insert into public\.notification_deliveries[\s\S]*?;/)[0], /contact_|\.notes/);
});

ok("first look: only a real waiting website is shown, and only a safe link", () => {
  assert.equal(siteLookFromRow(null), null); assert.equal(siteLookFromRow({ run_id: "a", state: "online_soon" }), null);
  const row = { run_id: "a", state: "waiting", goes_online_at: "2026-12-28T10:00:00Z", rounds_left: 2 };
  assert.equal(siteLookFromRow({ ...row, preview_url: "javascript:alert(1)" }).previewUrl, ""); assert.equal(siteLookFromRow({ ...row, preview_url: "https://look.example.app" }).previewUrl, "https://look.example.app/");
  assert.deepEqual(siteLookSettingsFromRow(null), { askFirst: false, days: 3, waiting: [] }); assert.equal(siteLookSettingsFromRow({ ask_first: true, days: 5, waiting: [row, {}] }).waiting.length, 1);
  assert.match(roundsLine(0), /used/); assert.match(roundsLine(1), /one more time/); assert.match(roundsLine(3), /3 more times/);
});
ok("first look: off by default, limited rounds, and an answer or time always ends the wait", () => {
  const sql = sqlOf("look_before_online");
  assert.match(sql, /ask_first boolean not null default false/); assert.match(sql, /greatest\(0, 3 - /); assert.match(sql, /nxq_release_website\(l\.run_id, 'time'\)/);
  const sender = read("supabase/functions/_shared/notification-email.ts");
  for (const template of ["account_look_at_website", "account_look_reminder"]) assert.ok(sql.includes(template) && sender.split(template).length >= 3);
});
ok("terms at signup: nobody agrees to a draft, and after the review the box is required", () => {
  assert.equal(termsVersion(false, "October 17, 2026"), ""); assert.deepEqual(signupTermsData(true, ""), {}); assert.equal(signupTermsProblem(false, ""), "");
  assert.deepEqual(signupTermsData(true, "October 17, 2026"), { terms_version: "October 17, 2026" }); assert.deepEqual(signupTermsData(false, "October 17, 2026"), {}); assert.match(signupTermsProblem(false, "October 17, 2026"), /agree/);
  assert.match(termsVersion(true), /^[A-Z][a-z]{2,8} [0-9]{1,2}, 20[0-9]{2}$/); // the shape draft 74 accepts
});

console.log(`\nAll ${n} small gap checks passed.`);
