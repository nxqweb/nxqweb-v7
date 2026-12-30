// Reads what Stripe says about money for a Terium plan: the finished payment page of a plan's payment link, and the tax inside an invoice. Pure rules, no network.
// Tested by scripts/test-plan-checkout.mjs.

export const checkoutEvents = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {});
const text = (value: unknown, pattern: RegExp) => (typeof value === "string" && pattern.test(value) ? value : "");
const cents = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);

export type PaidCheckout = { checkoutId: string; customerId: string; payCode: string; invoiceId: string; totalCents: number; taxCents: number; currency: string };

// null: not a paid monthly plan (a one-time payment, a page that is still waiting for the bank, a free one). Nothing to do.
export function readPaidCheckout(object: Fields): PaidCheckout | null {
  if (object.mode !== "subscription" || object.payment_status !== "paid") return null;
  const checkoutId = text(object.id, /^cs_[A-Za-z0-9_]{6,200}$/), customerId = text(object.customer, /^cus_[A-Za-z0-9]{6,64}$/);
  const totalCents = cents(object.amount_total), taxCents = cents(fields(object.total_details).amount_tax ?? 0);
  if (!checkoutId || !customerId || totalCents === null || taxCents === null || taxCents > totalCents) throw new Error("Stripe checkout is incomplete.");
  if (totalCents === 0) return null;
  return {
    checkoutId, customerId, totalCents, taxCents,
    payCode: text(object.client_reference_id, /^[A-Za-z0-9_-]{1,200}$/), invoiceId: text(object.invoice, /^in_[A-Za-z0-9]{6,120}$/), currency: String(object.currency || "").toUpperCase().slice(0, 3),
  };
}

// The sales tax inside a paid invoice. Newer Stripe versions list it in total_taxes, older ones in total_tax_amounts or tax. A partly paid or unreadable invoice counts as "no tax known".
export function invoiceTaxCents(invoice: Fields): number {
  const list = [invoice.total_taxes, invoice.total_tax_amounts].find(Array.isArray) as unknown[] | undefined;
  const tax = list ? list.reduce<number>((sum, entry) => sum + (cents(fields(entry).amount) ?? 0), 0) : cents(invoice.tax) ?? 0;
  const paid = cents(invoice.amount_paid), total = cents(invoice.total);
  return paid !== null && paid === total && tax > 0 && tax < paid ? tax : 0;
}
