// The "Usage this month" lines of the Account page. One reader per line: it asks the database and gives back a line, null (this client does not have it) or "unread" (could not be checked).
// ADDING A LINE (an AI allowance, receptionist minutes, ...): write one more reader and put it in `usageReaders`. The page needs no change.
import type { PortalHas } from "./portalTabs";

export type UsageLine = {
  key: string; label: string;
  value: string; // the number in words, such as "12 of 75 used"
  percent: number | null; // null: there is no limit, so no bar is drawn
  note?: string; href?: string;
};
export type UsageAnswer = UsageLine | null | "unread";
export type UsageDb = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
export type UsageReader = { label: string; read: (db: UsageDb, has: PortalHas) => Promise<UsageAnswer | UsageLine[]> };

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null);
export function meter(key: string, label: string, used: unknown, limit: unknown, more: Pick<UsageLine, "note" | "href"> = {}): UsageLine | "unread" {
  const u = count(used); const l = count(limit);
  if (u === null || l === null) return "unread";
  return { key, label, value: `${u.toLocaleString("en-US")} of ${l.toLocaleString("en-US")} used`, percent: l === 0 ? 100 : Math.min(100, Math.round((u / l) * 100)), ...more };
}

const storeUsage: UsageReader = {
  label: "Store",
  async read(db, has) {
    if (!has.store) return null;
    const { data, error } = await db.rpc("get_commerce_usage_summary", { target_client_id: null });
    if (error || !data || typeof data !== "object") return "unread";
    const d = data as Record<string, unknown>;
    const resets = typeof d.resets_at === "string" && !Number.isNaN(Date.parse(d.resets_at)) ? `Starts again on ${new Date(d.resets_at).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" })}.` : "";
    const products = meter("products", "New products", d.products_used, d.monthly_product_limit, { note: `${resets} Changing a product you already have is not counted.`.trim(), href: "/client/commerce/usage" });
    const photos = meter("photos", "Product photos", d.images_used, d.monthly_image_limit, { note: resets, href: "/client/commerce/usage" });
    return products === "unread" || photos === "unread" ? "unread" : [products, photos];
  },
};

const receptionistUsage: UsageReader = {
  label: "Receptionist",
  async read(db, has) {
    if (!has.receptionist) return null;
    const { data, error } = await db.rpc("client_my_receptionist_usage");
    if (error || !data || typeof data !== "object") return "unread";
    const d = data as Record<string, unknown>;
    return meter("receptionist", "Receptionist minutes", d.minutes_used, d.monthly_minute_cap, { note: "Starts again on the first of the month.", href: "/client/receptionist" });
  },
};

export const usageReaders: UsageReader[] = [storeUsage, receptionistUsage];

export async function readUsage(db: UsageDb, has: PortalHas, readers = usageReaders): Promise<{ lines: UsageLine[]; unread: string[] }> {
  const answers = await Promise.all(readers.map(async (reader) => { try { return { reader, answer: await reader.read(db, has) }; } catch { return { reader, answer: "unread" as const }; } }));
  return {
    lines: answers.flatMap(({ answer }) => (answer === null || answer === "unread" ? [] : answer)),
    unread: answers.filter(({ answer }) => answer === "unread").map(({ reader }) => reader.label),
  };
}
