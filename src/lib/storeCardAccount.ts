import { supabase } from "./supabaseClient";

// The client's own side of card payments: connect Stripe, check it, switch it on or off, refund an order. All of it goes through one signed-in function.
export type CardAccount = { status: "none" | "onboarding" | "ready" | "restricted" | "disconnected"; on: boolean; live: boolean };
export type CardAccountAnswer = { ok: true; account: CardAccount; url: string } | { ok: false; reason: string; retry: boolean };
export type RefundAnswer = { ok: true; full: boolean } | { ok: false; reason: string; retry: boolean };

const statuses = ["none", "onboarding", "ready", "restricted", "disconnected"] as const;
const row = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});
const statusOf = (value: unknown): CardAccount["status"] => statuses.find((status) => status === value) ?? "none";

// What the store settings say. null means this database does not have card payments yet, so nothing about them is shown.
export function cardAccountFromSettings(value: unknown): CardAccount | null {
  if (!value || typeof value !== "object") return null;
  const facts = row(value);
  return { status: statusOf(facts.account), on: facts.on === true, live: facts.live === true };
}
// Only Stripe's own pages.
export function stripeAccountUrl(value: unknown): string {
  try { const url = new URL(String(value ?? "")); return url.protocol === "https:" && ["accounts.stripe.com", "connect.stripe.com", "dashboard.stripe.com"].includes(url.hostname) && !url.username && !url.port ? url.toString() : ""; } catch { return ""; }
}

async function ask(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!supabase) return { ok: false, reason: "off" };
  try {
    const result = await supabase.functions.invoke("store-card-account", { body });
    if (!result.error) return row(result.data);
    const response = (result.error as { context?: unknown }).context;
    // No such function yet, or it is switched off: both simply mean "not available yet".
    if (response instanceof Response) return response.status === 404 ? { ok: false, reason: "off" } : row(await response.clone().json().catch(() => ({ ok: false, reason: "broken", retry: true })));
  } catch { /* below */ }
  return { ok: false, reason: "broken", retry: true };
}
const refused = (answer: Record<string, unknown>) => ({ ok: false as const, reason: String(answer.reason ?? "broken"), retry: answer.retry === true });

export async function askCardAccount(body: { action: "connect" } | { action: "refresh" } | { action: "switch"; on: boolean }): Promise<CardAccountAnswer> {
  const answer = await ask(body);
  return answer.ok === true ? { ok: true, account: { status: statusOf(answer.status), on: answer.on === true, live: answer.live === true }, url: stripeAccountUrl(answer.url) } : refused(answer);
}
export async function refundCardOrder(orderId: string, amountMinor: number | null): Promise<RefundAnswer> {
  const answer = await ask({ action: "refund", order_id: orderId, amount_minor: amountMinor });
  return answer.ok === true ? { ok: true, full: answer.full === true } : refused(answer);
}

export function cardAccountError(reason: string): string {
  if (reason === "off") return "Card payments are not switched on for your account yet. We will tell you when they are.";
  if (reason === "client_not_allowed") return "Card payments are not available for this account. Please contact us.";
  if (reason === "broken" || reason === "stripe_unreachable") return "We could not reach Stripe. Nothing was changed. Please try again.";
  return "Stripe could not open the sign up right now. Nothing was changed. Please try again, or message us if it keeps happening.";
}
export function refundError(answer: { reason: string; retry: boolean }): string {
  if (answer.reason === "off") return "Refunds are switched off right now. You can refund this payment in your Stripe dashboard.";
  if (answer.reason === "amount_invalid") return "That is more than what is left to refund. Nothing was sent back.";
  if (answer.reason === "already_refunded" || answer.reason === "charge_already_refunded") return "This order is already refunded.";
  if (answer.reason === "refunded_not_saved") return "The refund was sent. This page will show it in a moment.";
  if (/insufficient/.test(answer.reason)) return "Your Stripe balance is too low for this refund. Add money in your Stripe dashboard, then try again.";
  if (answer.retry) return "We did not get a clear answer from Stripe. Press Refund again with the same amount; it can never be sent twice.";
  return "Stripe did not accept this refund. Nothing was sent back. You can also refund it in your Stripe dashboard.";
}
