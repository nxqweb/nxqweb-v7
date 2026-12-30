// The step list on an order: only steps the database accepts, and plain words when it still refuses one.
import fs from "node:fs";
import { orderSteps, orderUpdateError, owesMoneyBack } from "../src/lib/orderSteps.ts";

let failures = 0;
function check(name, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures += 1;
}
const order = (fulfillment_status, payment_status = "paid", is_test = false) => ({ fulfillment_status, payment_status, is_test });
const steps = (o, more = {}) => orderSteps(o, { card: false, byHand: true, maySeeMoney: true, ...more }).join();

check("a paid order goes step by step", steps(order("new")) === "new,processing,cancelled" && steps(order("processing")) === "processing,ready_for_pickup,shipped,cancelled" && steps(order("ready_for_pickup")) === "ready_for_pickup,delivered,cancelled" && steps(order("shipped")) === "shipped,delivered");
check("money can go back after delivery", steps(order("delivered")) === "delivered,refunded" && steps(order("refunded", "refunded")) === "refunded");
check("nothing moves before the money is confirmed, except cancelling", steps(order("new", "pending")) === "new,cancelled");
check("a practice order moves without money", steps(order("new", "test_pending", true)) === "new,processing,cancelled");
check("an order that is not paid by hand is not held up", steps(order("new", "unpaid"), { byHand: false }) === "new,processing,cancelled");
check("paid and cancelled can be set to refunded", steps(order("cancelled")) === "cancelled,refunded" && owesMoneyBack(order("cancelled"), false));
check("cancelled and never paid is the end", steps(order("cancelled", "pending")) === "cancelled" && !owesMoneyBack(order("cancelled", "pending"), false));
check("a card order is refunded with its own button only", steps(order("delivered"), { card: true, byHand: false }) === "delivered" && steps(order("cancelled"), { card: true, byHand: false }) === "cancelled" && !owesMoneyBack(order("cancelled"), true));
check("somebody who may not handle money is not offered a refund", steps(order("delivered"), { maySeeMoney: false }) === "delivered" && steps(order("cancelled"), { maySeeMoney: false }) === "cancelled");
check("an unknown step stays where it is", steps(order("odd")) === "odd");

// The database's own list, read from the newest version of the function, must be the list used here.
const applied = fs.readdirSync("supabase/migrations").find((file) => /_finish_every_order\.sql$/.test(file));
const sql = fs.readFileSync(applied ? `supabase/migrations/${applied}` : "docs/drafts/migrations/82_finish_every_order.sql", "utf8");
const rows = [...sql.matchAll(/when '(\w+)' then next_fulfillment_status in \(([^)]*)\)/g)].map((m) => [m[1], m[2].replace(/[' ]/g, "")]);
check("the page and the database agree on every step", rows.length === 5 && rows.every(([from, list]) => steps(order(from)) === list));

check("a stock problem says what to do", /Inventory page/.test(orderUpdateError("Inventory conflict for order AB-1. Restore stock.")));
check("an unpaid order says what to press", /Confirm payment received/.test(orderUpdateError("Confirm the direct payment before processing or fulfilling this order.")));
check("card rules are shown as written, anything else stays calm", orderUpdateError("This order is not paid yet.") === "This order is not paid yet." && /left unchanged/.test(orderUpdateError("relation x does not exist")));
const page = fs.readFileSync("src/pages/ClientCommerceOrders.tsx", "utf8");
check("the page uses the list and tells the client when money is owed back", /steps\.includes\(value\)/.test(page) && /order-owes-money/.test(page));

console.log(failures ? `${failures} failed` : "All order step checks passed");
process.exit(failures ? 1 : 0);
