// What a staff member may see and do, as plain rules without React or the database, so a test can check them against draft 76.
// These rules only decide what is shown. What is allowed is decided in the database, by staff_do() and the read rules of draft 76.
import { placeList, type Place } from "./places.ts";

export type StaffArea = "orders" | "money" | "products" | "bookings" | "leads" | "reports";
export type StaffLevel = "see" | "change";
export type StaffRole = "manager" | "orders" | "products" | "bookings" | "viewer";
export type StaffAccess = {
  clientId: string; businessName: string; name: string; role: StaffRole; needsTwoStep: boolean;
  areas: Partial<Record<StaffArea, StaffLevel>>; parts: { store: boolean; booking: boolean; website: boolean };
  /** false: they work at `places` only (draft 90). true: the whole business, `places` are all its locations. */
  everywhere: boolean; places: Place[]; placesInUse: boolean;
};

export const staffRoles: { key: StaffRole; label: string; can: string }[] = [
  { key: "manager", label: "Manager", can: "Orders and payments, products, bookings, leads and reports" },
  { key: "orders", label: "Orders and customers", can: "Orders, customer requests, bookings and leads. Sees products, but can't change them" },
  { key: "products", label: "Products", can: "Products, photos, stock and categories" },
  { key: "bookings", label: "Bookings", can: "Appointments and leads" },
  { key: "viewer", label: "View only", can: "Sees orders, products, bookings, leads and reports. Changes nothing" },
];
export const roleLabel = (role: string) => staffRoles.find((item) => item.key === role)?.label ?? "Staff";

const areas: StaffArea[] = ["orders", "money", "products", "bookings", "leads", "reports"];
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {});

/** null: this login is on no team. "paused": on a team, but the access does not work right now. */
export function readStaffAccess(value: unknown): StaffAccess | "paused" | null {
  const row = record(value);
  if (row.paused === true) return "paused";
  const role = staffRoles.find((item) => item.key === row.role)?.key;
  if (typeof row.client_id !== "string" || !role) return null;
  const levels = record(row.areas), parts = record(row.parts), found: StaffAccess["areas"] = {};
  for (const area of areas) { const level = levels[area]; if (level === "see" || level === "change") found[area] = level; }
  return {
    clientId: row.client_id, role, areas: found, needsTwoStep: row.needs_two_step === true,
    businessName: typeof row.business_name === "string" && row.business_name ? row.business_name : "Your team",
    name: typeof row.name === "string" ? row.name : "",
    parts: { store: parts.store === true, booking: parts.booking === true, website: parts.website === true },
    everywhere: row.everywhere !== false, places: placeList(row.places), placesInUse: row.places_in_use === true,
  };
}

// ---- The pages a staff member can open ----
export type StaffPage = { href: string; label: string; hint: string; area: StaffArea; level: StaffLevel; part: keyof StaffAccess["parts"] };
export type StaffTabKey = "orders" | "products" | "bookings" | "website";
export type StaffTab = { key: StaffTabKey; label: string; href: string; pages: StaffPage[] };

export const staffTabs: { key: StaffTabKey; label: string; pages: StaffPage[] }[] = [
  { key: "orders", label: "Orders", pages: [
    { href: "/client/commerce/orders", label: "Orders", hint: "See orders and update shipping", area: "orders", level: "see", part: "store" },
    { href: "/client/commerce/requests", label: "Customer requests", hint: "Custom orders and questions", area: "orders", level: "see", part: "store" },
  ] },
  { key: "products", label: "Products", pages: [
    { href: "/client/commerce/products", label: "Products", hint: "What the store sells", area: "products", level: "see", part: "store" },
    { href: "/client/commerce/images", label: "Photos", hint: "Add pictures to products", area: "products", level: "change", part: "store" },
    { href: "/client/commerce/live", label: "Show or hide", hint: "Which products shoppers can see", area: "products", level: "change", part: "store" },
    { href: "/client/commerce/inventory", label: "Stock", hint: "How many are left", area: "products", level: "see", part: "store" },
    { href: "/client/commerce/categories", label: "Categories", hint: "Group the products", area: "products", level: "see", part: "store" },
  ] },
  { key: "bookings", label: "Bookings", pages: [
    { href: "/client/booking", label: "Appointments", hint: "Requests and confirmed times", area: "bookings", level: "see", part: "booking" },
    { href: "/client/today", label: "Today", hint: "Who is booked today", area: "bookings", level: "see", part: "booking" },
  ] },
  { key: "website", label: "Website", pages: [
    { href: "/client/business/leads", label: "Leads", hint: "People who contacted the website", area: "leads", level: "see", part: "website" },
    { href: "/client/business/reports", label: "Reports", hint: "The monthly report", area: "reports", level: "see", part: "website" },
  ] },
];

const reaches = (access: StaffAccess, area: StaffArea, level: StaffLevel) => access.areas[area] === "change" || (level === "see" && access.areas[area] === "see");

/** Only what the business has and the role reaches. A tab with one page carries that page's name. */
export function tabsForStaff(access: StaffAccess): StaffTab[] {
  return staffTabs.flatMap((tab) => {
    const pages = tab.pages.filter((page) => access.parts[page.part] && reaches(access, page.area, page.level));
    return pages.length ? [{ ...tab, pages, href: pages[0].href, label: pages.length === 1 ? pages[0].label : tab.label }] : [];
  });
}
export const staffPageFor = (access: StaffAccess, path: string) => tabsForStaff(access).flatMap((tab) => tab.pages).find((page) => page.href === path);

// ---- Who is on this page right now ----
// Set once by StaffPortal before any page is drawn. Never set for a main account, so every page behaves for them exactly as before.
let now: StaffAccess | null = null;
export function setStaffNow(access: StaffAccess | null) { now = access; }
export const isMainLogin = () => now === null;
export const staffNow = () => now;
/** The business a staff member works for, "" for the main account. */
export const staffBusiness = () => now?.businessName ?? "";
/** For a button that changes something: true for the main account and for a role that may change this area. */
export const mayChange = (area: StaffArea) => now === null || now.areas[area] === "change";
