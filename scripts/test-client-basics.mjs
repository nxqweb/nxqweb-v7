// Offline checks for the four basics (draft 55, owner chose them 2026-12-25): pay links, tax, receipts, the "one more detail" box, and who gets which email.
import assert from "node:assert/strict";
import fs from "node:fs";
import { activationLabel, checkTax, isPlanPaymentLink, isTestPaymentLink, paymentRequestMessage, payStep, planPayHref, planPaymentFromRow, readPayMemory, receiptNumber, receiptsFromRows } from "../src/lib/planPayment.ts";
import { activationRequestMessage } from "../src/lib/assistantAnswers.ts";
import { CLIENT_EMAIL_TEMPLATES, ensureEmailCopies, OWNER_EMAIL_TEMPLATES } from "../supabase/functions/_shared/notification-email.ts";
let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log("PASS", name); };
const read = (file) => fs.readFileSync(file, "utf8");
const sqlFiles = [...fs.readdirSync("supabase/migrations").map((f) => `supabase/migrations/${f}`), ...fs.readdirSync("docs/drafts/migrations").map((f) => `docs/drafts/migrations/${f}`)];
const sqlOf = (name) => read(sqlFiles.find((f) => new RegExp(`\\d_${name}\\.sql$`).test(f)));
const sql = sqlOf("client_basics");
// Everything that writes an account_ notice: the basics, plan changes, payment dates, change requests, and (still a draft) paused, back and open again, buying Web Link.
const noticeSql = ["client_basics", "plan_change_reaches_the_website", "payment_dates", "change_requests_get_an_answer", "report_and_cancel_notices", "look_before_online", "plain_messages", "web_link"].map(sqlOf).join("\n");

await ok("only a real Stripe payment link counts, and a test link is recognized", () => {
  for (const good of ["https://buy.stripe.com/abc123", " https://buy.stripe.com/test_9AQ_x12 "]) assert.ok(isPlanPaymentLink(good), good);
  for (const bad of ["", "http://buy.stripe.com/abc123", "https://buy.stripe.com.evil.example/abc123", "https://buy.stripe.com/abc123?x=1", "https://evil.example/https://buy.stripe.com/abc123", "javascript:alert(1)", "https://buy.stripe.com/a"]) assert.equal(isPlanPaymentLink(bad), false, bad);
  assert.ok(isTestPaymentLink("https://buy.stripe.com/test_abc123")); assert.equal(isTestPaymentLink("https://buy.stripe.com/abc123"), false);
});
await ok("the database checks the same link shape as the page", () => assert.equal(sql.match(/\^https:\/\/buy\\\.stripe\\\.com\/\[A-Za-z0-9_\]\{6,120\}\$/g).length, 3));
await ok("the pay button carries the client's code and email, and a bad link gives no button", () => {
  const row = { payment_due: true, amount: "50", plan_name: "Starter", reference: "TER-1", pay_note: null, pay_url: "https://buy.stripe.com/abc123" };
  assert.equal(planPayHref(planPaymentFromRow(row), "a@b.co"), "https://buy.stripe.com/abc123?client_reference_id=TER-1&prefilled_email=a%40b.co");
  assert.equal(planPayHref(planPaymentFromRow({ ...row, pay_url: "https://evil.example/x" }), null), null);
  assert.equal(planPaymentFromRow({}), null); assert.equal(planPaymentFromRow(null), null); assert.equal(planPaymentFromRow([]), null);
});
await ok("a late client never gets the link that starts a second monthly payment", () => assert.match(sql, /'pay_url', case when c\.billing_status::text in \('not_configured', 'activation_pending'\) and/));
await ok("after paying, or opening the payment page, the pay button steps aside until the client asks for it back", () => {
  const fresh = readPayMemory(null); const first = "2026-12-26T10:00:00.123456+00:00"; const later = "2026-12-28T10:00:00+00:00";
  assert.equal(payStep(fresh, null), "pay");
  assert.equal(payStep(fresh, first), "checking", "the message on file counts on a new device too");
  assert.equal(payStep({ ...fresh, said: true }, undefined), "checking"); assert.equal(payStep({ ...fresh, opened: true }, null), "opened");
  assert.equal(payStep(fresh, undefined), "unknown", "messages that could not be read are never taken for no payment");
  const back = { ...fresh, dismissed: first };
  assert.equal(payStep(back, first), "pay"); assert.equal(payStep(back, later), "checking", "saying it again counts again"); assert.equal(payStep({ ...back, opened: true }, first), "opened");
  for (const junk of ["", "{", "[]", "7", '{"opened":"yes","said":1,"dismissed":4}']) assert.deepEqual(readPayMemory(junk), fresh, junk);
  assert.ok(activationRequestMessage().startsWith(activationLabel));
});
await ok("receipts: both row shapes, no zero, failed or broken rows, tax only when it fits", () => {
  const rows = receiptsFromRows([{ id: "ab12-cd34-9", amount: "54.13", tax_amount: "4.13", currency: "usd", provider: "manual", paid_at: "2026-12-25T00:00:00Z" }, { id: "2", status: "active", amount: 50, recorded_at: "2026-11-25T00:00:00Z" }, { id: "3", status: "failed", amount: 50, recorded_at: "2026-11-25T00:00:00Z" }, { id: "4", amount: 0, paid_at: "x" }, { id: "5", amount: 5, tax_amount: 9, paid_at: "2026-11-25T00:00:00Z" }, null, "x"]);
  assert.deepEqual(rows.map((r) => [r.id, r.amount, r.tax, r.currency]), [["ab12-cd34-9", 54.13, 4.13, "USD"], ["2", 50, 0, "USD"], ["5", 5, 0, "USD"]]);
  assert.equal(receiptNumber(rows[0]), "R-AB12CD34"); assert.deepEqual(receiptsFromRows({}), []);
  assert.match(sql, /'R-' \|\| upper\(left\(replace\(receipt_id::text, '-', ''\), 8\)\)|R-' \|\| upper\(left\(replace\(receipt_id::text, '-', ''\), 8\)\)/);
});
await ok("tax: empty is none, junk and too much are refused", () => {
  assert.deepEqual(checkTax("", 50), { ok: true, tax: 0 }); assert.deepEqual(checkTax(" $4.13 ", 54.13), { ok: true, tax: 4.13 });
  for (const bad of ["-1", "abc", "4.133", "50", "60"]) assert.equal(checkTax(bad, 50).ok, false, bad);
});
await ok("the labelled messages match the labels the database sorts by", () => {
  assert.ok(paymentRequestMessage().startsWith("[Payment request]"));
  for (const label of ["Activation request", "Payment request", "Cancellation request"]) assert.ok(sql.includes(`[${label}]`), label);
  assert.match(read("src/lib/assistantAnswers.ts"), /"\[Activation request\]/);
});
await ok("a question about a setup that was already sent keeps its answer box", () => {
  const page = read("src/pages/ClientPortal.tsx");
  assert.match(page, /const answeringMoreInfo = clientDecisionStatus === "needs_owner_review" && Boolean\(targetedMoreInfoRequest\);/);
  assert.match(page, /const showTargetedQuestion = \(!setupComplete \|\| answeringMoreInfo\) && Boolean\(targetedMoreInfoRequest\) && Boolean\(targetedMoreInfoField\);/);
  assert.match(page, /\{showTargetedQuestion && targetedMoreInfoRequest && targetedMoreInfoField \? \(/);
  assert.ok(page.includes("notes.split(/NXQ (?:TARGETED )?MORE INFO REQUEST/)[0]"));
});
await ok("every notice the database writes for the owner or the client can become an email", () => {
  const written = new Set([...noticeSql.matchAll(/'(account_[a-z_]+)'/g)].map((m) => m[1]).filter((key) => key !== "account_notice"));
  assert.ok(written.size >= 10, [...written].join());
  for (const key of written) assert.ok(OWNER_EMAIL_TEMPLATES.has(key) || CLIENT_EMAIL_TEMPLATES.has(key), key);
  for (const key of [...OWNER_EMAIL_TEMPLATES, ...CLIENT_EMAIL_TEMPLATES].filter((k) => k.startsWith("account_"))) assert.ok(written.has(key), `${key} is never written`);
});
await ok("none of the new emails repeats typed text; the receipt email keeps its amount", async () => {
  const send = async (template_key, recipient_kind, metadata = {}) => {
    const rows = [];
    const store = { getClient: async () => ({ contact_email: "pat@gmail.com", qa_only: false, status: "lead" }), listOwnerEmails: async () => ["boss@gmail.com"], hasEmailCopy: async () => false, insertEmailDelivery: async (row) => { rows.push(row); } };
    await ensureEmailCopies(store, { id: "d", client_id: "c", channel: "in_app", recipient_kind, template_key, subject: "EVIL", body: "EVIL $54.13", priority: "high", metadata }, true);
    return rows;
  };
  const fresh = ["booking_request_new", "booking_request_cancelled", "business_domain_connected", "business_domain_action_required", "business_production_published"];
  for (const key of [...CLIENT_EMAIL_TEMPLATES].filter((k) => k.startsWith("account_") || fresh.includes(k))) { const [row] = await send(key, "client"); assert.ok(row && !/EVIL/.test(row.subject + row.body), key); }
  for (const key of [...OWNER_EMAIL_TEMPLATES].filter((k) => k.startsWith("account_"))) { const [row] = await send(key, "owner"); assert.ok(row && !/EVIL/.test(row.subject + row.body), key); }
  assert.equal((await send("website_change_status", "client", { status: "completed" })).length, 0);
  assert.equal((await send("website_change_status", "client", { status: "needs_info" })).length, 1);
  assert.match((await send("billing_payment_succeeded", "client"))[0].body, /\$54\.13/);
});
await ok("notices can never break a signup, a message or a payment, and clients cannot call them", () => {
  const triggers = [...sql.matchAll(/create or replace function public\.(nxq_notify_\w+)\(\)[\s\S]*?\n\$\$;/g)];
  assert.ok(triggers.length >= 5);
  for (const [body, name] of triggers) { assert.match(body, /exception when others then return/, name); assert.ok(sql.includes(`revoke all on function public.${name}() from public, anon, authenticated`), name); }
});
console.log(`\nAll ${n} client basics checks passed.`);
