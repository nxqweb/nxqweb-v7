// "Mark first payment received" (owner chose Option A, 2026-12-21): the owner switches a NEW client's billing to Active after the money arrived by hand
// (bank transfer, Zelle, cash...), until Stripe checkout exists. Pure rules only. It replaces the removed free test helper and never labels a client
// complimentary: the client counts as a paying customer from here on.

export const FIRST_PAYMENT_METHODS = ["Bank transfer", "Zelle", "Venmo", "PayPal", "Cash", "Check", "Card (taken by hand)", "Other"] as const;
// A plan's Stripe link keeps charging the client's card every month, so the client is never reminded to pay (draft 69 knows this way, migration 333 does not).
export const STRIPE_LINK_METHOD = "Stripe payment link";
export const PAYMENT_METHODS = [STRIPE_LINK_METHOD, ...FIRST_PAYMENT_METHODS] as const;
export type FirstPaymentMethod = (typeof PAYMENT_METHODS)[number];

export type FirstPaymentClient = { billing_status: string; qa_only: boolean | null };

// Only a client whose billing was never switched on can be marked; QA-only test clients are permanently non-billable (the server refuses them too).
export function canMarkFirstPayment(client: FirstPaymentClient): boolean {
  return ["not_configured", "activation_pending"].includes(client.billing_status) && client.qa_only !== true;
}

// Clients who pressed "I have paid" come first, the one waiting longest on top; the others keep their order.
export function paidFirst<T extends { id: string }>(waiting: T[], saidPaid: Record<string, string>): T[] {
  return waiting.map((client, at) => ({ client, at, said: saidPaid[client.id] ?? "" }))
    .sort((a, b) => (a.said && b.said ? a.said.localeCompare(b.said) : Number(Boolean(b.said)) - Number(Boolean(a.said))) || a.at - b.at).map((row) => row.client);
}

export type FirstPaymentInput = { amount: string; method: string; reference: string };
export type FirstPaymentCheck = { ok: true; amount: number; method: FirstPaymentMethod; reference: string; note: string } | { ok: false; error: string };

// Keeps letters, digits, spaces and a few safe symbols; anything else (control characters, angle brackets) becomes a space.
function cleanReference(value: string): string {
  return value.replace(/[^\p{L}\p{N} .,#:/_-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function checkFirstPayment(input: FirstPaymentInput): FirstPaymentCheck {
  const raw = input.amount.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(raw)) return { ok: false, error: "Enter the amount you received, for example 49 or 49.00." };
  const amount = Number(raw);
  if (!(amount > 0) || amount > 100000) return { ok: false, error: "The amount must be more than 0 and at most 100,000." };
  const method = PAYMENT_METHODS.find((m) => m === input.method);
  if (!method) return { ok: false, error: "Choose how the money arrived." };
  const reference = cleanReference(input.reference);
  const note = `First payment received by hand: $${amount.toFixed(2)} via ${method}${reference ? ` (ref: ${reference})` : ""}. No online charge was processed.`;
  return { ok: true, amount, method, reference, note };
}
