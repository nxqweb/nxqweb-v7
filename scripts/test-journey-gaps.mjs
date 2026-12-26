// Offline checks for the last gaps of the client walkthrough (2026-12-25): plan changes that reach the website (draft 68), payment dates (69), change requests with an answer (70).
import assert from "node:assert/strict";
import fs from "node:fs";
import { answersFrom, clientChangeState, FACTS, factsToSend, noUpdateReason, waitingChangesFromRows, waitingWhy } from "../src/lib/changeRequests.ts";
import { FIRST_PAYMENT_METHODS, PAYMENT_METHODS, STRIPE_LINK_METHOD } from "../src/lib/firstPayment.ts";
import { checkPayment, nextPaymentLine, oneTimeFromRows, paymentDatesFromRows, paymentIsNear, upgradeDifference } from "../src/lib/paymentDates.ts";
import { payCardFor } from "../src/lib/accountView.ts";
import { PAGE_LABELS, choosePages } from "../supabase/functions/_shared/multi-page.mjs";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
const read = (file) => fs.readFileSync(file, "utf8");
const files = ["supabase/migrations", "docs/drafts/migrations"].flatMap((dir) => fs.readdirSync(dir).map((name) => `${dir}/${name}`));
const sqlOf = (name) => read(files.find((file) => new RegExp(`\\d_${name}\\.sql$`).test(file)));
const now = Date.parse("2027-01-10T12:00:00Z");
const inDays = (days) => new Date(now + days * 86_400_000).toISOString();

ok("a bigger plan's page list in the database is every page the builder has", () => {
  const pages = JSON.parse(sqlOf("plan_change_reaches_the_website").match(/'\{information_architecture,pages\}', '(\[.+?\])'/)[1]);
  assert.deepEqual(pages, Object.values(PAGE_LABELS));
  assert.deepEqual(choosePages(pages, "growth"), Object.keys(PAGE_LABELS));
  assert.equal(choosePages(pages, "starter").length, 3);
});
ok("the fair one-time amount is the price difference for the days left, and nothing for a smaller plan, a late client or no date", () => {
  assert.deepEqual(upgradeDifference(50, 100, inDays(15), now), { amount: 25, days: 15 });
  assert.deepEqual(upgradeDifference(50, 100, inDays(10), now), { amount: 16.67, days: 10 });
  assert.deepEqual(upgradeDifference(50, 150, inDays(200), now), { amount: 100, days: 30 });
  for (const args of [[100, 50, inDays(15)], [50, 50, inDays(15)], [50, 100, null], [50, 100, inDays(-2)], [null, 100, inDays(15)], [0, 100, inDays(15)], [50, null, inDays(15)]]) assert.equal(upgradeDifference(...args, now), null, JSON.stringify(args));
});
ok("the database and the page know the same ways to pay, and only the Stripe link is new", () => {
  const inSql = [...sqlOf("payment_dates").match(/payment_method <> all \(array\[(.+?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...inSql].sort(), [...PAYMENT_METHODS].sort());
  assert.deepEqual(PAYMENT_METHODS.filter((m) => !FIRST_PAYMENT_METHODS.includes(m)), [STRIPE_LINK_METHOD]);
  assert.ok(sqlOf("payment_dates").includes(`(payment_method = '${STRIPE_LINK_METHOD}')`));
});
ok("a payment is checked before it is sent", () => {
  const form = { amount: "54.13", tax: "4.13", method: "Zelle", reference: "", months: "1" };
  assert.deepEqual(checkPayment(form), { ok: true, amount: 54.13, tax: 4.13, method: "Zelle", reference: "", months: 1 });
  for (const wrong of [{ amount: "0" }, { tax: "60" }, { method: "" }, { months: "0" }, { months: "13" }, { months: "1.5" }]) assert.equal(checkPayment({ ...form, ...wrong }).ok, false, JSON.stringify(wrong));
});
ok("the owner's list says who is late, and a card client is never called late", () => {
  const [row, card, none] = paymentDatesFromRows([
    { client_id: "1", business_name: "A", monthly_price: "50", billing_status: "active", next_payment_at: inDays(-3), pays_by_itself: false, one_time: [{ id: "f", amount: "12.50", plan_name: "Growth" }, { id: "g", amount: 0 }] },
    { client_id: "2", business_name: "B", next_payment_at: inDays(-3), pays_by_itself: true }, { client_id: "3" }, { business_name: "no id" }, null]);
  assert.match(nextPaymentLine(row, now).text, /^Was due January 7, 2027$/); assert.equal(nextPaymentLine(row, now).late, true);
  assert.match(nextPaymentLine(card, now).text, /^No card payment seen/); assert.match(nextPaymentLine(none, now).text, /^No date yet/);
  assert.deepEqual(row.oneTime, [{ id: "f", amount: 12.5, planName: "Growth" }]); assert.deepEqual(oneTimeFromRows({}), []);
});
ok("how to pay shows a week before the date for an active plan, and never without a date", () => {
  assert.equal(paymentIsNear(inDays(6), now), true); assert.equal(paymentIsNear(inDays(8), now), false); assert.equal(paymentIsNear(null, now), false);
  const card = (billingStatus, dueAt = null, cancelledAt = null) => payCardFor({ billingStatus, dueAt, cancelledAt }).show;
  assert.equal(card("active"), false); assert.equal(card("active", new Date().toISOString()), true); assert.equal(card("active", new Date(Date.now() + 20 * 86_400_000).toISOString()), false);
  assert.equal(card("past_due"), true); assert.equal(card("cancelled", new Date().toISOString()), false); assert.equal(card("past_due", null, new Date().toISOString()), false);
});
ok("the daily check reminds, marks late, and never stops a client's service", () => {
  const body = sqlOf("payment_dates").match(/create or replace function public\.nxq_check_payment_dates\(\)[\s\S]*?\n\$\$;/)[0];
  assert.doesNotMatch(body, /billing_status = 'frozen'|billing_frozen_at/);
  assert.match(body, /coalesce\(billing_provider, ''\) <> 'complimentary'/); assert.match(body, /not qa_only/);
});
ok("facts: only what was filled in is sent, and only facts the build lane accepts", () => {
  assert.deepEqual(factsToSend({ contact_phone: " 555 1 ", about: "  ", add_services: "Hedges\n\n Lawn \nHedges" }), { contact_phone: "555 1", add_services: ["Hedges", "Lawn"] });
  assert.deepEqual(factsToSend({}), {});
  const lane = read("supabase/functions/classify-business-change-request/index.ts").match(/supportedPatchKeys = new Set\(\[(.+?)\]\)/)[1];
  for (const { key } of FACTS) assert.ok(lane.includes(`"${key}"`) && sqlOf("change_requests_get_an_answer").includes(`'${key}'`), key);
});
ok("the owner reads why something waits and why a website cannot be updated", () => {
  const [item] = waitingChangesFromRows([{ id: "1", status: "failed", reason: "Build failed", request_type: "new_page", client_ready: true, site_built: true, build_running: false, answers: [{ question: "Q", answer: "A" }, {}] }, {}]);
  assert.equal(waitingWhy(item), "It did not work. Build failed"); assert.equal(item.type, "new page"); assert.equal(item.answers.length, 1); assert.equal(noUpdateReason(item), "");
  assert.match(noUpdateReason({ ...item, buildRunning: true }), /A build is running/); assert.match(noUpdateReason({ ...item, siteBuilt: false }), /not been built/); assert.match(noUpdateReason({ ...item, clientReady: false }), /not approved/);
});
ok("a client reads plain words for every state, and the reason when the answer was no", () => {
  const sql = "submitted classifying queued building preview_ready published needs_info blocked cancelled failed".split(" ");
  for (const status of sql) { const state = clientChangeState(status, {}); assert.ok(state.label && !/risk|safe|classif|queue|_/i.test(state.label + state.detail), status); }
  assert.equal(clientChangeState("cancelled", { client_note: "That address is taken" }).detail, "That address is taken");
  assert.deepEqual(answersFrom([{ answer: "Yes" }, { question: "x" }, "y"]), [{ question: "", answer: "Yes" }]);
});
ok("the new owner cards keep the older ones until their database update is in", () => {
  assert.match(read("src/components/OwnerChangeRequests.tsx"), /result\.error\?\.code === "PGRST202"\) \{ setMissing\(true\)/);
  assert.match(read("src/pages/OwnerBillingLifecycle.tsx"), /paymentDatesReady \? <a[\s\S]*?recordPayment\(client\)/);
  assert.match(read("src/components/OwnerPaymentDates.tsx"), /payment_key: key\.current/);
});
console.log(`\nAll ${n} journey gap checks passed.`);
