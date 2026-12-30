// Offline checks for the owner "Mark first payment received" card on /owner/billing (owner chose Option A, 2026-12-21). It replaces the removed free
// test helper: the owner records a payment that arrived by hand and switches a NEW client's billing on. Pure rules plus source checks. No network.
import assert from "node:assert/strict";
import fs from "node:fs";
import { canMarkFirstPayment, checkFirstPayment, paidFirst, FIRST_PAYMENT_METHODS, PAYMENT_METHODS } from "../src/lib/firstPayment.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };

ok("only new clients whose billing was never switched on are offered, never QA-only ones", () => {
  assert.ok(canMarkFirstPayment({ billing_status: "activation_pending", qa_only: false }));
  assert.ok(canMarkFirstPayment({ billing_status: "not_configured", qa_only: null }));
  for (const s of ["active", "past_due", "freeze_review", "frozen", "cancelled", ""]) assert.equal(canMarkFirstPayment({ billing_status: s, qa_only: false }), false, s);
  assert.equal(canMarkFirstPayment({ billing_status: "activation_pending", qa_only: true }), false);
});
ok("a client who said they paid comes first, the longest waiting on top; the others keep their order", () => {
  const ids = (said) => paidFirst(["a", "b", "c", "d"].map((id) => ({ id })), said).map((c) => c.id).join("");
  assert.equal(ids({}), "abcd");
  assert.equal(ids({ c: "2026-12-26T10:00:00Z", d: "2026-12-25T10:00:00Z" }), "dcab");
});
ok("amounts: normal ones pass, with or without $ and commas", () => {
  for (const [v, want] of [["49", 49], ["$49.00", 49], ["1,250.5", 1250.5], [" 99.99 ", 99.99]]) { const r = checkFirstPayment({ amount: v, method: "Zelle", reference: "" }); assert.ok(r.ok, v); assert.equal(r.amount, want); }
});
ok("amounts: zero, negative, junk, too many decimals and too large are refused", () => {
  for (const v of ["0", "0.00", "-5", "abc", "", "49.999", "1e3", "100001", "9999999"]) assert.equal(checkFirstPayment({ amount: v, method: "Zelle", reference: "" }).ok, false, v);
});
ok("the method must be one from the list", () => {
  assert.equal(checkFirstPayment({ amount: "49", method: "", reference: "" }).ok, false);
  assert.equal(checkFirstPayment({ amount: "49", method: "Bitcoin", reference: "" }).ok, false);
  for (const m of PAYMENT_METHODS) assert.ok(checkFirstPayment({ amount: "49", method: m, reference: "" }).ok, m);
});
ok("the note says what arrived and that nothing was charged; the reference is cleaned and capped", () => {
  const r = checkFirstPayment({ amount: "49", method: "Bank transfer", reference: "  INV-42 <script>\n\tx  " });
  assert.ok(r.ok);
  assert.match(r.note, /^First payment received by hand: \$49\.00 via Bank transfer \(ref: INV-42 script x\)\. No online charge was processed\.$/);
  const long = checkFirstPayment({ amount: "1", method: "Cash", reference: "y".repeat(300) });
  assert.ok(long.ok && long.note.length < 220);
  assert.doesNotMatch(checkFirstPayment({ amount: "1", method: "Cash", reference: "" }).note, /ref:/);
});
ok("the card uses only the four guarded owner billing functions, switches to active with provider manual, and never complimentary", () => {
  const card = fs.readFileSync("src/components/OwnerFirstPayment.tsx", "utf8");
  const rpcs = [...card.matchAll(/\.rpc\("(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(rpcs, ["owner_record_payment", "owner_record_first_payment", "owner_set_client_billing_state", "owner_set_payment_tax"]);
  assert.match(card, /payment_amount: checked\.amount,\s*payment_method: checked\.method === STRIPE_LINK_METHOD \? "Other" : checked\.method,\s*payment_reference: checked\.reference \|\| null,/);
  assert.match(card, /next_billing_status: "active",\s*next_billing_provider: "manual",\s*billing_note: checked\.note,/);
  assert.doesNotMatch(card, /complimentary"/);
  assert.doesNotMatch(card, /\.from\(|dangerouslySetInnerHTML|fetch\(|functions\.invoke/);
});
ok("the old way is used only when the database does not have the new function yet, never after another error", () => {
  const card = fs.readFileSync("src/components/OwnerFirstPayment.tsx", "utf8");
  assert.match(card, /if \(result\.error\?\.code === "PGRST202"\) \{\s*result = await supabase\.rpc\("owner_set_client_billing_state"/);
  assert.match(card, /if \(result\.error\?\.code === "PGRST202"\) \{\s*result = await supabase\.rpc\("owner_record_first_payment"/);
  assert.equal(card.match(/owner_set_client_billing_state/g).length, 1);
});
ok("the database function knows the same ways to pay, writes the same note, and accepts every cleaned reference", () => {
  const file = [...fs.readdirSync("supabase/migrations").map((f) => `supabase/migrations/${f}`), ...fs.readdirSync("docs/drafts/migrations").map((f) => `docs/drafts/migrations/${f}`)].find((f) => /\d_owner_record_first_payment\.sql$/.test(f));
  assert.ok(file, "the function's file is missing");
  const sql = fs.readFileSync(file, "utf8");
  const methods = [...sql.match(/payment_method <> all \(array\[(.+?)\]\)/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(methods, [...FIRST_PAYMENT_METHODS]);
  for (const part of ["'First payment received by hand: $'", "' via '", "' (ref: '", "'. No online charge was processed.'"]) assert.ok(sql.includes(part), part);
  const r = checkFirstPayment({ amount: "49", method: "Zelle", reference: `<b>\u0000\n${"z".repeat(200)}` });
  assert.ok(r.ok && r.reference.length <= 80 && !/[<>\p{Cc}]/u.test(r.reference));
});
ok("the owner must confirm, and the buttons are off while one is saving", () => {
  const card = fs.readFileSync("src/components/OwnerFirstPayment.tsx", "utf8");
  assert.match(card, /const sure = window\.confirm\(/); assert.match(card, /if \(!sure\) return;/);
  assert.match(card, /disabled=\{Boolean\(busyId\)\}/); assert.match(card, /if \(!supabase \|\| busyId\) return;/);
  assert.match(card, /This does not charge anyone and does not approve the client\./);
});
ok("the billing page shows the card and the Stripe links card still gets what it needs", () => {
  const page = fs.readFileSync("src/pages/OwnerBillingLifecycle.tsx", "utf8");
  assert.match(page, /<OwnerFirstPayment clients=\{clients\} saidPaid=\{saidPaid\} onDone=/);
  assert.match(page, /billing_frozen_at, status, qa_only/);
});
ok("the server function allows exactly this move (not configured or activation pending to active) and refuses QA-only clients", () => {
  const sql = fs.readFileSync("supabase/migrations/187_human_billing_freeze_and_exception_recovery.sql", "utf8");
  assert.match(sql, /when selected_client\.billing_status in \('not_configured','activation_pending'\) and next_billing_status='active' then true/);
  assert.match(sql, /if selected_client\.qa_only then raise exception 'QA-only clients are permanently non-billable\.'/);
});
console.log(`\nAll ${n} first payment checks passed.`);
