// Offline test: the Commerce dashboard tells the owner, in plain words, which orders need action (practice orders never count), and a
// store with no products shows a friendly "opening soon" message. Email alerts need a verified domain, so the dashboard is the alert.
import fs from "node:fs";
import { orderAttentionMessage } from "../src/lib/orderAttention.ts";
import { numbersFromAnswer, numbersFromEverything, pageFromEverything, readOrderNumbers, readOrders } from "../src/lib/orderPages.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const summarizeOrderAttention = (answer) => { const n = numbersFromEverything(answer, "2026-12-28T08:00:00Z"); return { awaitingPayment: n.awaitingPayment, toShip: n.toSend, total: n.orders }; };
const orders = [
  { payment_status: "pending", fulfillment_status: "new", is_test: false },
  { payment_status: "pending", fulfillment_status: "new", is_test: false },
  { payment_status: "paid", fulfillment_status: "processing", is_test: false },
  { payment_status: "paid", fulfillment_status: "shipped", is_test: false },
  { payment_status: "paid", fulfillment_status: "delivered", is_test: false },
  { payment_status: "pending", fulfillment_status: "cancelled", is_test: false },
  { payment_status: "pending", fulfillment_status: "new", is_test: true },
];
const a = summarizeOrderAttention({ orders });
check("unpaid open orders count as waiting for payment confirmation", a.awaitingPayment === 2, JSON.stringify(a));
check("paid orders that are not shipped yet count as ready to ship", a.toShip === 1, JSON.stringify(a));
check("shipped, delivered and cancelled orders need no action", a.awaitingPayment + a.toShip === 3);
check("only real waiting states count: failed, refunded and practice-pending payments never tell the owner to act", ["failed", "refunded", "test_pending"].every((p) => { const r = summarizeOrderAttention({ orders: [{ payment_status: p, fulfillment_status: "new", is_test: false }] }); return r.awaitingPayment === 0 && r.toShip === 0; }));
check("an order refunded in part still has to be sent, and is done once it is", summarizeOrderAttention({ orders: [{ payment_status: "partially_refunded", fulfillment_status: "new", is_test: false }] }).toShip === 1 && summarizeOrderAttention({ orders: [{ payment_status: "partially_refunded", fulfillment_status: "shipped", is_test: false }] }).toShip === 0);
check("a paid order that is ready for pickup needs no more action from the owner", summarizeOrderAttention({ orders: [{ payment_status: "paid", fulfillment_status: "ready_for_pickup", is_test: false }] }).toShip === 0 && summarizeOrderAttention({ orders: [{ payment_status: "paid", fulfillment_status: "processing", is_test: false }] }).toShip === 1);
check("practice (test) orders never count", summarizeOrderAttention({ orders: [{ payment_status: "pending", fulfillment_status: "new", is_test: true }] }).awaitingPayment === 0 && a.total === 6);
check("missing, null or malformed data gives zeros and never crashes", JSON.stringify(summarizeOrderAttention(null)) === JSON.stringify({ awaitingPayment: 0, toShip: 0, total: 0 }) && summarizeOrderAttention({ orders: "x" }).total === 0 && summarizeOrderAttention({ orders: [null, 5, {}] }).awaitingPayment === 0);
check("plain-words message: singular, plural, both, none", orderAttentionMessage({ awaitingPayment: 1, toShip: 0, total: 1 }) === "1 order is waiting for you to confirm payment."
  && orderAttentionMessage({ awaitingPayment: 2, toShip: 0, total: 2 }) === "2 orders are waiting for you to confirm payment."
  && orderAttentionMessage({ awaitingPayment: 1, toShip: 3, total: 4 }) === "1 order is waiting for you to confirm payment and 3 paid orders are ready to ship."
  && orderAttentionMessage({ awaitingPayment: 0, toShip: 0, total: 0 }) === "No orders are waiting for you right now.");

const dash = fs.readFileSync("src/pages/ClientCommerceDashboard.tsx", "utf8");
check("the dashboard asks for the numbers, not for every order, and shows the card with a link to Orders", /readOrderNumbers\(supabase, startOfToday\(\)\)/.test(dash) && !/rpc\("get_my_commerce_orders"\)/.test(dash) && /data-testid="orders-waiting-card"/.test(dash) && /href="\/client\/commerce\/orders"/.test(dash) && /orderAttentionMessage\(orderAttention\)/.test(dash));
check("orders load in the background, only once a store exists, and a failure only hides the card", /if \(\(catalogResult\.data as CatalogSummary \| null\)\?\.storefront\) void loadOrderAttention\(\);\s*setLoading\(false\);/.test(dash) && /async function loadOrderAttention\(\) \{[\s\S]{0,500}catch \{ \/\* the card simply stays hidden \*\/ \}/.test(dash));

// ---------- orders in steps (draft migration 89, and the older function while it is not there) ----------
const shop = { summary: { orders: 60 }, orders: Array.from({ length: 60 }, (_, i) => ({ id: `o${i}`, order_number: `N-${i}`, customer_name: i === 7 ? "Zoë Park" : "Shopper", customer_email: null, payment_status: i % 2 ? "paid" : "unpaid", fulfillment_status: i < 10 ? "new" : "delivered", is_test: false, placed_at: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString() })) };
const page = (ask) => pageFromEverything(shop, { show: "all", search: "", limit: 50, ...ask });
check("the newest 50 come first, and the page knows there are more", page({}).orders.length === 50 && page({}).orders[0].id === "o59" && page({}).matching === 60 && page({}).summary.orders === 60);
check("a search finds an old order by name or number, accents or not", page({ search: "zoe" }).orders.map((o) => o.id).join() === "o7" && page({ search: "n-12" }).matching === 1);
check("the filters show what they say", page({ show: "open" }).matching === 10 && page({ show: "unpaid" }).matching === 30 && page({ show: "to_send" }).matching === 5);
check("an order that was paid back is not waiting for payment", numbersFromEverything({ orders: ["refunded", "partially_refunded", "paid", "unpaid"].map((payment_status) => ({ payment_status, fulfillment_status: "shipped" })) }, "2026-12-28T08:00:00Z").unpaid === 1);
check("broken answers give zeros", numbersFromAnswer(null).orders === 0 && numbersFromAnswer({ unpaid: "x", to_send_next: 5 }).toSendNext.length === 0 && pageFromEverything("x", { show: "all", search: "", limit: 5 }).orders.length === 0);
const asked = []; const store = (answers) => ({ rpc: async (name, args) => { asked.push([name, args]); return answers[name] ?? { data: null, error: { code: "PGRST202", message: "not found" } }; } });
const newer = await readOrders(store({ get_my_commerce_orders_page: { data: { orders: [{ id: "a" }], matching: 9, summary: { orders: 9 } }, error: null } }), { show: "open", search: " zoe ", limit: 9999 });
check("the newer function is asked with a limit", newer.page.matching === 9 && asked.length === 1 && asked[0][1].p_limit === 500 && asked[0][1].p_search === "zoe", JSON.stringify(asked));
const older = await readOrders(store({ get_my_commerce_orders: { data: shop, error: null } }), { show: "all", search: "", limit: 50 }); const olderNumbers = await readOrderNumbers(store({ get_my_commerce_orders: { data: shop, error: null } }), "2026-12-01T00:30:00Z");
check("without it the older one answers the same questions", older.page.orders.length === 50 && olderNumbers.numbers.unpaid === 30 && olderNumbers.numbers.placedToday === 30);
const broken = await readOrders(store({ get_my_commerce_orders_page: { data: null, error: { code: "57014", message: "too slow" } } }), { show: "all", search: "", limit: 50 });
check("a real failure stays a failure and does not ask for everything instead", broken.page === null && broken.error.code === "57014" && asked.at(-1)[0] === "get_my_commerce_orders_page");
check("the setup section no longer talks about a build and migration plan and says only the store name is required", !/build and migration plan/.test(dash) && /Only the store name is required/.test(dash) && /Open store setup form/.test(dash));
const front = fs.readFileSync("src/pages/PublicCommerceStorefront.tsx", "utf8");
check("an empty store says it is opening soon instead of a technical line", /Our shop is opening soon\./.test(front) && /New products are on the way\. Please check back soon\./.test(front) && !/No products are live yet/.test(front));
check("the empty message is styled for the store theme", /\.store-empty/.test(fs.readFileSync("src/styles/storefront-theme.css", "utf8")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll order-attention checks passed (offline).");
process.exit(failures ? 1 : 0);
