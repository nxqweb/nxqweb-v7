// The store's own checkout page (/store/<slug>/checkout): its address, the address boxes, what is still missing, and what this browser tab remembers.
// Pure rules, no network. The order functions still take ONE address line, so nothing about the server changes: the boxes are joined here.
import { validateCheckout, type CheckoutForm } from "./storeCatalog.ts";
import type { DeliveryMethod } from "./storeShipping.ts";
import { innerPath, shownPath } from "./sitePlace.ts";

export type StoreView = "shop" | "checkout";
export const checkoutPath = (slug: string) => shownPath(`/store/${slug}/checkout`);
export const viewFromPath = (path: string): StoreView => (/^\/store\/[^/]+\/checkout\/?$/.test(innerPath(path)) ? "checkout" : "shop");

// Separate boxes, so the browser can fill in the whole address with one tap. Limits add up to less than the database's 1000 characters.
export type AddressParts = { street: string; apt: string; city: string; region: string; zip: string };
export const addressLimits: Record<keyof AddressParts, number> = { street: 200, apt: 80, city: 120, region: 80, zip: 20 };
export const emptyAddress: AddressParts = { street: "", apt: "", city: "", region: "", zip: "" };
export function composeAddress(parts: AddressParts): string {
  const at = (key: keyof AddressParts) => parts[key].replace(/\s+/g, " ").trim();
  return [at("street"), at("apt"), at("city"), [at("region"), at("zip")].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

// In the order the boxes appear on the page, so the first problem is the one that gets the cursor.
export const problemOrder = ["email", "name", "street", "city", "zip"] as const;
export type CheckoutProblem = (typeof problemOrder)[number];
export type CheckoutProblems = Partial<Record<CheckoutProblem, string>>;
// typed is null when a saved address is used as it is.
export function checkoutProblems(form: CheckoutForm, typed: AddressParts | null, addressNeeded: boolean): CheckoutProblems {
  const { name, email } = validateCheckout(form, false);
  const problems: CheckoutProblems = { ...(email ? { email } : {}), ...(name ? { name } : {}) };
  if (!addressNeeded || !typed) return problems;
  if (!typed.street.trim()) problems.street = "Please enter the street address to ship to.";
  if (!typed.city.trim()) problems.city = "Please enter the city.";
  if (!typed.zip.trim()) problems.zip = "Please enter the ZIP code.";
  return problems;
}

// Typed details survive a refresh and the trip to the card page and back. They stay in this tab only (session storage), run out after a day and are
// removed as soon as an order goes through. An address that came from a shopper's account is not copied here, and nothing about a card ever is.
export type KeptDetails = { name: string; email: string; phone: string; note: string; place: AddressParts; changingAddress: boolean; delivery: DeliveryMethod };
export const keptDetailsKey = (slug: string) => `store-checkout-details:${slug}`;
export const serializeDetails = (details: KeptDetails, now: number) => JSON.stringify({ ...details, at: now });
export function restoreDetails(raw: string | null, now: number): KeptDetails | null {
  try {
    const value = JSON.parse(raw || "null") as Record<string, unknown> | null;
    const at = Number(value?.at);
    if (!value || typeof value !== "object" || !(at <= now && now - at < 24 * 3_600_000)) return null;
    const text = (from: unknown, max: number) => (typeof from === "string" ? from.slice(0, max) : "");
    const place = (value.place && typeof value.place === "object" ? value.place : {}) as Record<string, unknown>;
    return {
      name: text(value.name, 160), email: text(value.email, 254), phone: text(value.phone, 80), note: text(value.note, 2000),
      place: { street: text(place.street, addressLimits.street), apt: text(place.apt, addressLimits.apt), city: text(place.city, addressLimits.city), region: text(place.region, addressLimits.region), zip: text(place.zip, addressLimits.zip) },
      changingAddress: value.changingAddress === true, delivery: value.delivery === "pickup" ? "pickup" : "ship",
    };
  } catch { return null; }
}

// "PayPal or Venmo", for the quiet second way to pay.
export const listWays = (ways: string[]) => (ways.length < 2 ? ways.join("") : `${ways.slice(0, -1).join(", ")} or ${ways[ways.length - 1]}`);
export const firstName = (name: string) => name.trim().split(/\s+/)[0]?.slice(0, 40) ?? "";
