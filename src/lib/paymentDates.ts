import { checkTax } from "./planPayment.ts";
import { checkFirstPayment, type FirstPaymentMethod } from "./firstPayment.ts";

// When a client pays next, and what the owner records when money arrives by hand (draft 69). Pure rules only.

export type OneTimeAmount = { id: string; amount: number; planName: string };
export type PaymentDateRow = {
  clientId: string; businessName: string; monthlyPrice: number; status: string; nextPaymentAt: string | null; paysByItself: boolean; lastPaidAt: string | null; oneTime: OneTimeAmount[];
};

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const words = (value: unknown) => (typeof value === "string" ? value : "");
const dateOrNull = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

export function oneTimeFromRows(rows: unknown): OneTimeAmount[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const value = record(row); const amount = Number(value.amount);
    return words(value.id) && amount > 0 ? [{ id: words(value.id), amount, planName: words(value.plan_name) }] : [];
  });
}

export function paymentDatesFromRows(rows: unknown): PaymentDateRow[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const value = record(row);
    if (!words(value.client_id)) return [];
    return [{
      clientId: words(value.client_id), businessName: words(value.business_name) || "A client", monthlyPrice: Number(value.monthly_price) || 0, status: words(value.billing_status),
      nextPaymentAt: dateOrNull(value.next_payment_at), paysByItself: value.pays_by_itself === true, lastPaidAt: dateOrNull(value.last_paid_at), oneTime: oneTimeFromRows(value.one_time),
    }];
  });
}

const dayMs = 86_400_000;
export const longDay = (value: string) => new Date(value).toLocaleDateString("en-US", { dateStyle: "long" });

// One short line per client on the owner's list.
export function nextPaymentLine(row: PaymentDateRow, now = Date.now()): { text: string; late: boolean } {
  if (!row.nextPaymentAt) return { text: row.paysByItself ? "Pays by card on their own. No date yet." : "No date yet. Record a payment, or set the date.", late: false };
  const late = Date.parse(row.nextPaymentAt) < now - dayMs;
  if (row.paysByItself) return { text: late ? `No card payment seen for ${longDay(row.nextPaymentAt)}. Look it up in Stripe.` : `Card payment expected ${longDay(row.nextPaymentAt)}`, late };
  return { text: late ? `Was due ${longDay(row.nextPaymentAt)}` : `Next payment ${longDay(row.nextPaymentAt)}`, late };
}

// A client who pays by hand sees how to pay from a week before the date. The database has the last word (it knows who pays by card).
export const paymentIsNear = (dueAt: string | null, now = Date.now()) => dueAt !== null && Date.parse(dueAt) < now + 7 * dayMs;

export type PaymentForm = { amount: string; tax: string; method: string; reference: string; months: string };
export type PaymentCheck = { ok: true; amount: number; tax: number; method: FirstPaymentMethod; reference: string; months: number } | { ok: false; error: string };
export function checkPayment(form: PaymentForm): PaymentCheck {
  const checked = checkFirstPayment(form);
  if (!checked.ok) return checked;
  const tax = checkTax(form.tax, checked.amount);
  if (!tax.ok) return tax;
  const months = Number(form.months);
  if (!Number.isInteger(months) || months < 1 || months > 12) return { ok: false, error: "A payment covers 1 to 12 months." };
  return { ok: true, amount: checked.amount, tax: tax.tax, method: checked.method, reference: checked.reference, months };
}

// A fair one-time amount for a bigger plan in the middle of a paid month: the price difference for the days that are left. Null when there is nothing to suggest.
export function upgradeDifference(oldPrice: number | null, newPrice: number | null, nextPaymentAt: string | null, now = Date.now()): { amount: number; days: number } | null {
  if (oldPrice === null || newPrice === null || !(oldPrice > 0) || !(newPrice > oldPrice) || !nextPaymentAt) return null;
  const days = Math.min(30, Math.ceil((Date.parse(nextPaymentAt) - now) / dayMs));
  if (!(days >= 1)) return null;
  const amount = Math.round(((newPrice - oldPrice) * days * 100) / 30) / 100;
  return amount > 0 ? { amount, days } : null;
}
