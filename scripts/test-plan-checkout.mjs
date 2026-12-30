// A client's first payment through the plan's Stripe link (draft 86): the real webhook file with a pretend Stripe signature and a pretend database. No network, no real key.
// The database rules themselves are tested by docs/drafts/migrations/86_first_payment_by_itself.test.sql.
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { invoiceTaxCents, readPaidCheckout } from "../supabase/functions/_shared/plan-checkout.ts";
import { planPayHref, planPaymentFromRow } from "../src/lib/planPayment.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${JSON.stringify(detail).slice(0, 500)}`}`); if (!ok) failures += 1; };
const throws = (run) => { try { run(); return false; } catch { return true; } };

// ---- reading what Stripe sends
const page = (more = {}) => ({ id: "cs_test_abcdef123", mode: "subscription", payment_status: "paid", customer: "cus_abcdef12", client_reference_id: "TER-1-" + "a".repeat(32), invoice: "in_abcdef12", amount_subtotal: 5000, amount_total: 5413, total_details: { amount_tax: 413 }, currency: "usd", ...more });
const paid = readPaidCheckout(page());
check("a paid page gives customer, code, invoice, total and tax", paid.customerId === "cus_abcdef12" && paid.payCode.endsWith("a".repeat(32)) && paid.invoiceId === "in_abcdef12" && paid.totalCents === 5413 && paid.taxCents === 413 && paid.currency === "USD");
check("a one-time payment, a page still waiting for the bank and a free one are left alone", [{ mode: "payment" }, { payment_status: "unpaid" }, { payment_status: "no_payment_required" }, { amount_total: 0, total_details: null }].every((more) => readPaidCheckout(page(more)) === null));
check("a broken page is refused, a strange code counts as none", throws(() => readPaidCheckout(page({ customer: null }))) && throws(() => readPaidCheckout(page({ amount_total: "5413" }))) && throws(() => readPaidCheckout(page({ total_details: { amount_tax: 9999 } }))) && readPaidCheckout(page({ client_reference_id: "a b<script>" })).payCode === "");
const bill = { amount_paid: 5413, total: 5413 };
check("the tax of an invoice, in Stripe's new and old shapes", invoiceTaxCents({ ...bill, total_taxes: [{ amount: 400 }, { amount: 13 }] }) === 413 && invoiceTaxCents({ ...bill, total_tax_amounts: [{ amount: 413 }] }) === 413 && invoiceTaxCents({ ...bill, tax: 413 }) === 413);
check("no tax, a part payment or nonsense: no tax is claimed", [{ ...bill }, { ...bill, tax: null, total_taxes: null }, { amount_paid: 100, total: 5413, tax: 413 }, { ...bill, tax: 5413 }, { ...bill, total_taxes: [{ amount: "4" }] }].every((invoice) => invoiceTaxCents(invoice) === 0));

// ---- the real webhook file, with its database replaced
const place = fs.mkdtempSync(path.join(os.tmpdir(), "plan-checkout-"));
fs.writeFileSync(path.join(place, "package.json"), '{"type":"module"}');
fs.cpSync("supabase/functions/_shared", path.join(place, "_shared"), { recursive: true });
fs.mkdirSync(path.join(place, "hook"));
const source = fs.readFileSync("supabase/functions/ingest-stripe-webhook/index.ts", "utf8");
fs.writeFileSync(path.join(place, "hook/index.ts"), source.replace('import { createClient } from "../_shared/database-client.ts";', "const createClient:any=(globalThis as any).pretendClient;"));
const secret = "pretend-signing-words";
const env = { NXQ_BILLING_ENABLED: "true", STRIPE_WEBHOOK_SECRET: secret, SUPABASE_URL: "https://mock.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "pretend" };
let handler; let db;
globalThis.Deno = { env: { get: (name) => env[name] }, serve: (run) => { handler = run; } };
const fresh = (more = {}) => ({ links: {}, events: [], applied: [], referral: [], connects: [], outcome: { outcome: "connected" }, taxColumn: true, hasDraft: true, ...more });
globalThis.pretendClient = () => ({
  from(table) {
    const where = {}; let row = null;
    const answer = () => {
      if (table === "billing_provider_customer_links") return { data: db.links[where.provider_customer_id] ? { client_id: "client-1", status: "active" } : null, error: null };
      if (table === "clients") return { data: { id: "client-1", qa_only: false }, error: null };
      if (table === "billing_provider_events" && row) {
        if ("tax_amount" in row && !db.taxColumn) return { data: null, error: { code: "PGRST204", message: "no column" } };
        if (row.event_type === "payment_succeeded" && db.events.some((e) => e.normalized_payload.invoice_id && e.normalized_payload.invoice_id === row.normalized_payload.invoice_id)) return { data: null, error: { code: "23505", message: "twice" } };
        db.events.push({ ...row, id: `row-${db.events.length + 1}` }); return { data: { id: `row-${db.events.length}` }, error: null };
      }
      if (table === "billing_provider_events") return { data: db.events.find((e) => e.provider_event_id === where.provider_event_id) ?? null, error: null };
      return { data: null, error: null };
    };
    const query = { select: () => query, eq: (key, value) => { where[key] = value; return query; }, insert: (values) => { row = values; return query; }, single: async () => answer(), maybeSingle: async () => answer(), then: (done) => done(answer()) };
    return query;
  },
  async rpc(name, args) {
    if (name === "nxq_connect_paying_client") { if (!db.hasDraft) return { data: null, error: { code: "PGRST202", message: "missing" } }; db.connects.push(args); if (db.outcome.outcome === "connected") db.links[args.target_customer_id] = true; return { data: db.outcome, error: null }; }
    if (name === "apply_verified_billing_provider_event") db.applied.push(args.target_event_id);
    if (name === "nxq_record_referral_first_payment") db.referral.push(args.target_amount);
    return { data: {}, error: null };
  },
});
await import(pathToFileURL(path.join(place, "hook/index.ts")).href);
const now = Math.floor(Date.now() / 1000); let number = 0;
async function send(type, object, { signed = true, id = `evt_pretend_${++number}` } = {}) {
  const raw = JSON.stringify({ id, type, created: now, livemode: false, data: { object } });
  const mark = createHmac("sha256", signed ? secret : "other words").update(`${now}.${raw}`).digest("hex");
  const answer = await handler(new Request("https://mock.supabase.co/functions/v1/ingest-stripe-webhook", { method: "POST", headers: { "stripe-signature": `t=${now},v1=${mark}` }, body: raw }));
  return { status: answer.status, ...(await answer.json()) };
}
const invoice = { id: "in_abcdef12", customer: "cus_abcdef12", amount_paid: 5413, total: 5413, currency: "usd", total_taxes: [{ amount: 413 }] };

db = fresh();
const early = await send("invoice.paid", invoice, { id: "evt_invoice" });
const done = await send("checkout.session.completed", page());
const again = await send("invoice.paid", invoice, { id: "evt_invoice" });
check("the usual first payment: the invoice comes too early, the page connects the client and counts the money, the repeated invoice is not counted again", early.status === 400 && done.status === 200 && again.status === 202 && again.reason === "already_counted" && db.events.length === 1 && db.applied.length === 1, { early, done, again });
check("the database is asked with the price without tax, and the tax is stored next to the whole amount", db.connects[0].target_net_amount === 50 && db.connects[0].target_currency === "USD" && db.events[0].amount === 54.13 && db.events[0].tax_amount === 4.13);
check("a reward for a referral is counted from the money without tax", db.referral.length === 1 && db.referral[0] === 50);
const next = await send("invoice.paid", { ...invoice, id: "in_nextmonth1" });
check("the next month counts by itself, with its tax", next.status === 200 && db.events.length === 2 && db.events[1].tax_amount === 4.13);

db = fresh({ links: { cus_abcdef12: true } });
await send("invoice.paid", invoice); const second = await send("checkout.session.completed", page());
check("the other order gives one payment too", second.reason === "already_counted" && db.events.length === 1);
db = fresh(); await send("checkout.session.completed", page({ invoice: null })); await send("invoice.paid", invoice);
check("a page without its invoice number only connects, the invoice brings the money", db.events.length === 1 && db.connects.length === 1);
db = fresh(); const waiting = await send("checkout.session.completed", page({ payment_status: "unpaid" })); const later = await send("checkout.session.async_payment_succeeded", page());
check("a slow bank payment counts when the money is there, not before", waiting.reason === "not_a_paid_plan" && later.status === 200 && db.events.length === 1 && db.connects.length === 1);
db = fresh({ outcome: { outcome: "needs_look", reason: "amount" } }); const look = await send("checkout.session.completed", page());
check("what does not fit is answered, so Stripe stops repeating it, and counts nothing", look.status === 202 && look.needs_look === true && db.events.length === 0 && db.applied.length === 0);
db = fresh(); const forged = await send("checkout.session.completed", page(), { signed: false });
check("without Stripe's signature nothing is read", forged.status === 401 && db.connects.length === 0);
db = fresh({ hasDraft: false, taxColumn: false, links: { cus_abcdef12: true } }); const before = await send("checkout.session.completed", page()); await send("invoice.paid", invoice);
check("before the database update everything works as it did: the page is left alone, the invoice of a linked client still counts", before.reason === "not_set_up" && db.events.length === 1 && !("tax_amount" in db.events[0]));

// ---- the client's side
const row = { payment_due: true, amount: 50, plan_name: "Starter", pay_url: "https://buy.stripe.com/abc123", reference: "WEB-0123456789AB-" + "f".repeat(32), by_itself: true };
check("the whole pay code travels in the link", new URL(planPayHref(planPaymentFromRow(row), null)).searchParams.get("client_reference_id") === row.reference && planPaymentFromRow(row).byItself === true && planPaymentFromRow({ ...row, by_itself: "yes" }).byItself === false);
const card = fs.readFileSync("src/components/PlanPayCard.tsx", "utf8");
check("the page promises \"by itself\" only when the server says so, and looks for the payment a limited number of times", card.match(/options\?\.byItself/g).length >= 3 && /looks >= 40/.test(card) && /visibilityState !== "visible"/.test(card));

fs.rmSync(place, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll first-payment checks passed (pretend Stripe and database).");
process.exit(failures ? 1 : 0);
