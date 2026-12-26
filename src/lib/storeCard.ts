// Paying by card on the store page (migration 325 and the store-card-* functions). Pure rules: which answers to trust, what to remember in this browser, and the words.
// The button only appears when the store itself says card checkout is on, so nothing here shows on an older database.
import { friendlyCheckoutError } from "./storeCatalog.ts";

export type CardMode = "off" | "test" | "live";
export const cardModeFrom = (value: unknown): CardMode => (value === "live" || value === "test" ? value : "off");

export type CardAnswer =
  | { kind: "pay"; url: string; sessionId: string }
  | { kind: "paid"; orderNumber: string; total: number; currency: string; test: boolean }
  | { kind: "open" }
  | { kind: "closed" }
  | { kind: "again" } // that checkout is over: start a fresh one
  | { kind: "error"; message: string; stock: boolean };

// A shopper is only ever sent to Stripe's own payment page.
export function stripePageUrl(value: unknown): string {
  try { const url = new URL(String(value ?? "")); return url.protocol === "https:" && url.hostname === "checkout.stripe.com" && !url.username && !url.password && !url.port ? url.toString() : ""; } catch { return ""; }
}
const sessionPattern = /^cs_(test|live)_[A-Za-z0-9_]{4,255}$/;
const busy = "We could not reach the card page. Your card was not charged and your cart is still here. Please try again.";
const away = "Card payments are not available right now. Your card was not charged and your cart is still here. Please try again later or contact the shop.";
const tooSmall = "This total is too small to pay by card. Add something to your cart or pay another way. Your card was not charged.";
const cardRefusals = new Set(["This store is not taking card payments right now.", "This store's currency cannot be paid by card here."]);
const person = "Your payment needs a quick look by the shop. Please do not pay again. Contact the shop and give them your email.";

export function readCardAnswer(value: unknown): CardAnswer {
  const row = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const error = (message: string, stock = false): CardAnswer => ({ kind: "error", message, stock });
  if (row.ok === true) {
    if (row.state === "pay") { const url = stripePageUrl(row.url); return url && typeof row.session_id === "string" && sessionPattern.test(row.session_id) ? { kind: "pay", url, sessionId: row.session_id } : error(busy); }
    if (row.state === "paid") return { kind: "paid", orderNumber: String(row.order_number ?? ""), total: Number(row.total) || 0, currency: /^[A-Z]{3}$/.test(String(row.currency)) ? String(row.currency) : "USD", test: row.test === true };
    if (row.state === "open") return { kind: "open" };
    if (row.state === "closed") return { kind: "closed" };
    return error(busy);
  }
  if (row.reason === "start_again") return { kind: "again" };
  if (row.reason === "payment_needs_a_person") return error(person);
  if (row.reason === "already_paid") return error("This order is already paid. Check your email for the receipt.");
  if (row.reason === "order_refused") {
    // The server's exact sentences (migration 325). Product names can hold any word, "Birthday Card Set" included, so a single word proves nothing.
    const text = String(row.message ?? "");
    if (text === "This order total cannot be paid by card.") return error(tooSmall);
    return error(cardRefusals.has(text) ? away : friendlyCheckoutError(text), /available stock|no longer available/i.test(text));
  }
  if (row.reason === "too_many") return error("Too many tries. Please wait a little and try again.");
  return error(row.retry === true ? busy : away);
}

// While the shopper is on Stripe's page this tab remembers which payment it was, so coming back always ends in a clear answer. Never any card or contact detail.
export const pendingCardKey = (slug: string) => `store-card-payment:${slug}`;
export type PendingCard = { session: string; finished: boolean };
export function restorePendingCard(raw: string | null, now: number): PendingCard | null {
  try {
    const value = JSON.parse(raw || "null") as { session?: unknown; at?: unknown; finished?: unknown } | null;
    const at = Number(value?.at);
    return typeof value?.session === "string" && sessionPattern.test(value.session) && at <= now && now - at < 24 * 3_600_000 ? { session: value.session, finished: value.finished === true } : null;
  } catch { return null; }
}
export const serializePendingCard = (session: string, now: number, finished = false) => JSON.stringify({ session, at: now, finished });

// "?card=done" means Stripe says the shopper finished; anything else (the back link, the browser's back button) means they left. Both are checked with the server.
export function finishedOnStripe(search: string): { finished: boolean; session: string } {
  const params = new URLSearchParams(search);
  const session = params.get("session") || "";
  return { finished: params.get("card") === "done", session: sessionPattern.test(session) ? session : "" };
}
export function withoutCardParam(search: string): string { const params = new URLSearchParams(search); if (params.has("card")) { params.delete("card"); params.delete("session"); } const text = params.toString(); return text ? `?${text}` : ""; }

// ---------- the client's side: money in a currency's smallest unit, and what a card order looks like in the orders list
const noDecimals = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);
export function toMinorUnits(text: string, currency: string): number | null {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/^[$€£¥]\s*/, ""));
  if (!match) return null;
  const whole = noDecimals.has(currency.toUpperCase());
  if (whole && match[2] && Number(match[2]) !== 0) return null;
  const minor = whole ? Number(match[1]) : Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  return minor > 0 ? minor : null;
}
export type CardOrderInfo = { state: string; refunded: number; soldOut: string; problem: string };
export function cardOrderInfo(row: unknown): CardOrderInfo | null {
  const raw = row && typeof row === "object" ? row as { payment_provider?: unknown; metadata?: unknown } : {};
  if (raw.payment_provider !== "stripe_checkout") return null;
  const card = ((raw.metadata as Record<string, unknown> | null)?.card_payment ?? {}) as Record<string, unknown>;
  return { state: String(card.status ?? ""), refunded: Number(card.refunded) || 0, soldOut: typeof card.sold_out === "string" ? card.sold_out.slice(0, 300) : "", problem: typeof card.problem === "string" ? card.problem : "" };
}
export function cardOrderNote(info: CardOrderInfo, refundedText: string): string {
  if (info.problem === "disputed") return "The customer disputed this payment with their bank. Answer it in your Stripe dashboard before the deadline there.";
  if (info.problem === "dispute_lost") return "The bank decided the dispute for the customer, so the money went back to them. This order does not count as a sale.";
  if (info.problem === "refund_failed") return "A refund did not reach the customer's card, so the money is back in your Stripe balance. Try the refund again below, or pay the customer back another way.";
  if (info.soldOut) return `Paid, but ${info.soldOut} sold out just before the payment arrived. Restock it or refund the order.`;
  if (info.state === "paid") return info.refunded > 0 ? `Paid by card. ${refundedText} refunded.` : "Paid by card. The money is in your Stripe account.";
  if (info.state === "open" || info.state === "creating") return "The customer is on the card page. If they do not pay, this order closes by itself and the items go back on sale.";
  return "The card payment was not completed. Nothing was charged.";
}
