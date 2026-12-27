import { orderPaymentHref } from "./paymentLinks.ts";

// How a client pays Terium for their own plan, and the receipts they get back (owner chose "the four that hurt most", 2026-12-25). Pure rules only.
// Not to be confused with paymentLinks.ts callers in a client's store: that money goes to the client, this money goes to Terium.

export type PlanPaymentOptions = { due: boolean; amount: number; planName: string; payUrl: string | null; payNote: string; reference: string; byItself: boolean }; // byItself: a paid plan switches on without a person
export type PaymentReceipt = { id: string; amount: number; tax: number; currency: string; provider: string; paidAt: string; oneTime: boolean; paidUntil: string | null };

const planLink = /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]{6,120}$/;
export const isPlanPaymentLink = (value: string) => planLink.test(value.trim());
export const isTestPaymentLink = (value: string) => /^https:\/\/buy\.stripe\.com\/test_/.test(value.trim());

const words = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

export function planPaymentFromRow(row: unknown): PlanPaymentOptions | null {
  const value = record(row);
  if (!value || typeof value.payment_due !== "boolean") return null;
  const amount = Number(value.amount);
  const url = words(value.pay_url, 200);
  return {
    due: value.payment_due, amount: Number.isFinite(amount) && amount > 0 ? amount : 0, planName: words(value.plan_name, 80),
    payUrl: isPlanPaymentLink(url) ? url : null, payNote: words(value.pay_note, 400), reference: words(value.reference, 80), byItself: value.by_itself === true,
  };
}

// The reference is the client's own pay code (or only their client code until draft 86 is applied): it travels to Stripe and says whose money arrived.
export function planPayHref(options: PlanPaymentOptions, email: string | null): string | null {
  if (!options.payUrl) return null;
  return orderPaymentHref("stripe", options.payUrl, { orderNumber: options.reference, total: options.amount, currency: "USD", email });
}

// Whether the pay button may show. A client who paid must not be able to start a second monthly payment, and a person can need days to switch a plan on. So after "I have paid" (the
// message on file counts on every page and device) or after the payment page was opened (only this browser knows), the button makes room for a question. The client can always get it back.
export type PayMemory = { opened: boolean; said: boolean; dismissed: string }; // dismissed: when the "I have paid" message was sent that the client took back
export type PayStep = "pay" | "opened" | "checking" | "unknown";
export const payMemoryKey = (clientId: string) => `nxq-plan-pay-${clientId}`;
export const activationLabel = "[Activation request]";

export function readPayMemory(raw: string | null): PayMemory {
  let value: Record<string, unknown> | null = null;
  try { value = record(JSON.parse(raw || "null")); } catch { /* unreadable: nothing is remembered */ }
  return { opened: value?.opened === true, said: value?.said === true, dismissed: words(value?.dismissed, 60) };
}

// saidPaidAt: when the newest "I have paid" message was sent, null when there is none, undefined when that could not be read.
export function payStep(memory: PayMemory, saidPaidAt: string | null | undefined): PayStep {
  const takenBack = Boolean(saidPaidAt) && Date.parse(saidPaidAt ?? "") <= Date.parse(memory.dismissed);
  if (memory.said || (saidPaidAt && !takenBack)) return "checking";
  if (memory.opened) return "opened";
  return saidPaidAt === undefined ? "unknown" : "pay";
}

export function paymentRequestMessage(): string {
  return "[Payment request] I am ready to pay for my plan. Please send me a payment link.";
}

// Rows of current_client_payment_receipts(), or the payment rows of current_client_value_history() until migration draft 55 is applied.
export function receiptsFromRows(rows: unknown): PaymentReceipt[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const value = record(row);
    const amount = Number(value?.amount);
    const paidAt = value?.paid_at ?? value?.recorded_at;
    if (!value || typeof value.id !== "string" || !(amount > 0) || typeof paidAt !== "string") return [];
    if (typeof value.status === "string" && value.status.toLowerCase() !== "active") return [];
    const tax = Number(value.tax_amount);
    return [{ id: value.id, amount, tax: tax > 0 && tax < amount ? tax : 0, currency: words(value.currency, 3).toUpperCase() || "USD", provider: words(value.provider, 40), paidAt, oneTime: value.kind === "one_time", paidUntil: typeof value.paid_until === "string" ? value.paid_until : null }];
  });
}

export const receiptNumber = (receipt: Pick<PaymentReceipt, "id">) => `R-${receipt.id.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase()}`;

// "Of that, sales tax" on the owner's first-payment card: empty means none.
export function checkTax(raw: string, amount: number): { ok: true; tax: number } | { ok: false; error: string } {
  const text = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!text) return { ok: true, tax: 0 };
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(text)) return { ok: false, error: "Enter the tax as a number, for example 4.13, or leave it empty." };
  const tax = Number(text);
  if (tax >= amount) return { ok: false, error: "The tax must be less than the amount received." };
  return { ok: true, tax };
}
