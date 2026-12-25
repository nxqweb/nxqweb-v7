// What the client's Account page says: plan, what is included, products, payments and contact details, all from what the database really holds.
// Pure functions, no React and no database, so a test can pin every sentence. Rule: something that could not be read is left out or says so; it is never shown as zero or guessed.
import { formatStatus, formatUsd } from "./format.ts";
import { productFamilyCatalog, productTiers } from "./productCatalog.ts";
import type { MyProduct } from "./myProducts.ts";

export type AccountTone = "good" | "waiting" | "problem";

export type AccountClient = {
  businessName: string; contactName: string; contactEmail: string; contactPhone: string; clientCode: string;
  createdAt: string | null; billingStatus: string; dueAt: string | null; monthlyPrice: number | null; pausedAt: string | null; cancelledAt: string | null;
};
export type AccountPlanKeys = { family: string; tier: string; tierName: string };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const dateOrNull = (value: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null);

export function clientFromRow(row: Record<string, unknown>): AccountClient {
  const price = row.monthly_price === null || row.monthly_price === undefined ? NaN : Number(row.monthly_price);
  return {
    businessName: text(row.business_name), contactName: text(row.contact_name), contactEmail: text(row.contact_email), contactPhone: text(row.contact_phone), clientCode: text(row.client_code),
    createdAt: dateOrNull(row.created_at), billingStatus: text(row.billing_status) || "not_configured", dueAt: dateOrNull(row.billing_due_at),
    monthlyPrice: Number.isFinite(price) && price > 0 ? price : null, pausedAt: dateOrNull(row.paused_at), cancelledAt: dateOrNull(row.cancelled_at),
  };
}

export function planStatus(client: AccountClient): { tone: AccountTone; label: string; detail: string } {
  if (client.cancelledAt || client.billingStatus === "cancelled") return { tone: "problem", label: "Cancelled", detail: "You are not billed any more." };
  if (client.billingStatus === "frozen") return { tone: "problem", label: "Paused", detail: "Your service is paused until a payment is sorted out." };
  if (client.pausedAt) return { tone: "problem", label: "Paused", detail: "Your site stays visible, but takes no new orders, requests or inquiries." };
  if (client.billingStatus === "past_due" || client.billingStatus === "freeze_review") return { tone: "problem", label: "Payment late", detail: "Your service still works. Please look at Billing." };
  if (client.billingStatus === "active") return { tone: "good", label: "Active", detail: "Your plan is on." };
  return { tone: "waiting", label: "Not started yet", detail: "Your plan starts once your first payment is in." };
}

const shortFamily = (slug: string) => productFamilyCatalog.find((family) => family.slug === slug)?.name.replace(/^Terium-/, "") ?? "";

export function planTitle(plan: AccountPlanKeys | null): { name: string; product: string } | null {
  if (!plan || !plan.tierName) return null;
  return { name: plan.tierName, product: productLabel(plan.family) };
}

// The written promises of a plan are for websites. A store plan is described by its real monthly limits (see the usage section), so nothing is promised here that a store plan does not have.
export function planIncludes(plan: AccountPlanKeys | null): string[] {
  if (!plan || plan.family !== "business") return [];
  return productTiers.find((tier) => tier.key === plan.tier)?.features ?? [];
}

const productLabels: Record<string, string> = { business: "Website", commerce: "Store", booking: "Booking", membership: "Members" };
export function productLabel(slug: string): string { return productLabels[slug] ?? (shortFamily(slug) || formatStatus(slug.replaceAll("-", " "))); }

const productPages: Record<string, string> = { business: "/client/business", commerce: "/client/commerce", booking: "/client/booking", membership: "/client/members" };

export type ProductLine = { key: string; label: string; detail: string; state: string; tone: AccountTone; href: string | null };
// Only the main plan has a price in the database, so a product on top of it says so instead of showing a price nobody stored.
export function productLines(items: MyProduct[], mainFamily: string): ProductLine[] {
  return items.filter((item) => item.status !== "cancelled").map((item) => {
    const main = item.product === mainFamily;
    const state = item.status === "paused" ? "Paused" : item.usable ? "On" : "Not on yet";
    return {
      key: item.product, label: productLabel(item.product), detail: main ? "Your main plan" : "Added to your account",
      state, tone: state === "On" ? "good" as const : state === "Paused" ? "problem" as const : "waiting" as const, href: productPages[item.product] ?? null,
    };
  });
}

export type PaymentLine = { id: string; amount: string; at: string; how: string; state: string };
const paymentStates: Record<string, string> = { active: "Recorded", paid: "Paid", succeeded: "Paid", refunded: "Refunded", failed: "Did not go through", pending: "Waiting" };
export function paymentLines(history: unknown): PaymentLine[] | null {
  const rows = history && typeof history === "object" ? (history as { payments?: unknown }).payments : null;
  if (!Array.isArray(rows)) return null;
  return rows.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const r = row as Record<string, unknown>;
    const amount = Number(r.amount); const at = dateOrNull(r.recorded_at); const id = text(r.id);
    if (!id || !at || !Number.isFinite(amount)) return [];
    const currency = /^[A-Za-z]{3}$/.test(text(r.currency)) ? text(r.currency).toUpperCase() : "USD";
    const status = text(r.status);
    return [{
      id, at, amount: currency === "USD" ? formatUsd(amount) : `${amount.toFixed(2)} ${currency}`,
      how: text(r.provider) === "manual" ? "Paid to Terium directly" : text(r.provider) === "stripe" ? "Card, through Stripe" : formatStatus(text(r.provider)) || "Payment",
      state: paymentStates[status] ?? (formatStatus(status) || "Recorded"),
    }];
  });
}

export function nextPayment(client: AccountClient): { date: string | null; sentence: string } {
  if (client.cancelledAt || client.billingStatus === "cancelled") return { date: null, sentence: "No more payments: your plan is cancelled." };
  if (client.dueAt) return { date: client.dueAt, sentence: "" };
  return { date: null, sentence: client.billingStatus === "active" ? "No date is set for your next payment yet." : "Nothing is due yet." };
}

// The website's own address: a connected domain first, then the address it is published at. Null when there is no live website.
export function websiteAddress(domains: unknown, liveUrl: unknown): { host: string; href: string } | null {
  const connected = Array.isArray(domains) ? domains.find((d) => d && typeof d === "object" && (d as Record<string, unknown>).automation_state === "connected") as Record<string, unknown> | undefined : undefined;
  const url = connected ? `https://${text(connected.domain_name)}` : text(liveUrl);
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? { host: parsed.hostname.replace(/^www\./, ""), href: parsed.href } : null;
  } catch { return null; }
}

// Contact details the client may change (draft 61). The same rules as the database function, so the button is only on for something it accepts.
export function contactProblem(name: string, phone: string): string {
  const cleanName = name.trim(); const cleanPhone = phone.trim();
  if (cleanName.length < 1 || cleanName.length > 120 || /[<>]/.test(cleanName)) return "Write a name of up to 120 characters, without < or >.";
  if (cleanPhone && (!/^\+?[0-9 ().-]{7,30}$/.test(cleanPhone) || cleanPhone.replace(/\D/g, "").length < 7)) return "Write a phone number with at least 7 digits, or leave it empty.";
  return "";
}
