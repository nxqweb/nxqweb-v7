// Per-place stock for a shop (migration 307, draft 20). Plain logic plus the database calls, so a Node test can check them. The page "My places" is HIDDEN until 307 is
// applied (the one switch is src/lib/locationStockConfig.ts). Quantities here are what the business COUNTS; selling does not take stock from a place yet (a separate, gated change).
import type { SupabaseClient } from "@supabase/supabase-js";

export type Place = { id: string; name: string; city: string };
export type Variant = { variantId: string; label: string };
export type StockRow = { locationId: string; variantId: string; quantity: number; reserved: number; lowThreshold: number };
export type Movement = { id: string; locationId: string; variantId: string; delta: number; quantityAfter: number; reason: string; note: string; createdAt: string };
export type StockState = { places: Place[]; variants: Variant[]; stock: StockRow[]; movements: Movement[] };
export type ChangeKind = "received" | "count" | "damaged" | "theft" | "correction";
export interface LocationStockGateway {
  load(): Promise<StockState>;
  change(input: { locationId: string; variantId: string; kind: ChangeKind; amount: number; note: string; key: string }): Promise<void>;
  transfer(input: { fromId: string; toId: string; variantId: string; qty: number; note: string; key: string }): Promise<void>;
}

export const freeOf = (row: Pick<StockRow, "quantity" | "reserved">) => Math.max(0, row.quantity - row.reserved);
export type Badge = "out" | "low" | "ok";
// "Out" = nothing free to sell from this place; "Low" = the business set a low mark and free stock is at or below it.
export function stockBadge(row: StockRow): Badge {
  const free = freeOf(row);
  if (free <= 0) return "out";
  return row.lowThreshold > 0 && free <= row.lowThreshold ? "low" : "ok";
}
export const BADGE_LABELS: Record<Badge, string> = { out: "Out", low: "Low", ok: "In stock" };

export const REASON_LABELS: Record<string, string> = {
  received: "Received", count: "Counted", damaged: "Damaged", theft: "Lost or stolen", correction: "Corrected", sale: "Sold", return: "Returned to stock",
  reserve: "Held for an order", release: "Released from an order", transfer_out: "Moved out", transfer_in: "Moved in",
};
export const CHANGE_KINDS: { kind: ChangeKind; label: string; hint: string }[] = [
  { kind: "received", label: "Received more", hint: "How many arrived" },
  { kind: "count", label: "I counted", hint: "How many are on the shelf now" },
  { kind: "damaged", label: "Damaged", hint: "How many to take off" },
  { kind: "theft", label: "Lost or stolen", hint: "How many to take off" },
  { kind: "correction", label: "Correct a mistake", hint: "Use + or - (for example -2)" },
];

// Checks what the person typed and gives the number to send (for "count" it is the counted total; for the rest it is the change). Same rules as the database.
export function checkChange(kind: ChangeKind, text: string, row: Pick<StockRow, "quantity" | "reserved"> | undefined): { error: string } | { amount: number } {
  const raw = text.trim();
  if (!/^[+-]?\d{1,6}$/.test(raw)) return { error: "Type a whole number, for example 5." };
  const n = Number(raw);
  const quantity = row?.quantity ?? 0; const reserved = row?.reserved ?? 0;
  if (kind === "count") {
    if (n < 0) return { error: "A count cannot be below zero." };
    if (n < reserved) return { error: `${reserved} are held for open orders, so the count cannot be lower than that.` };
    return { amount: n };
  }
  if (n === 0) return { error: "The change cannot be zero." };
  if (kind === "received") { if (n < 0) return { error: "Received stock adds. Use \"Damaged\" or \"Correct a mistake\" to take some off." }; return { amount: n }; }
  if (kind === "damaged" || kind === "theft") {
    const remove = Math.abs(n);
    if (remove > quantity - reserved) return { error: `Only ${Math.max(0, quantity - reserved)} are free to take off (the rest are held for open orders).` };
    return { amount: -remove };
  }
  if (n < 0 && quantity + n < reserved) return { error: `That would drop below the ${reserved} held for open orders.` };
  return { amount: n };
}
export function checkTransfer(fromId: string, toId: string, qtyText: string, source: Pick<StockRow, "quantity" | "reserved"> | undefined): { error: string } | { qty: number } {
  if (!fromId || !toId) return { error: "Choose where it is moving from and to." };
  if (fromId === toId) return { error: "Choose two different places." };
  if (!/^\d{1,6}$/.test(qtyText.trim()) || Number(qtyText) <= 0) return { error: "Type a whole number above zero." };
  const qty = Number(qtyText);
  if (!source || qty > source.quantity - source.reserved) return { error: `Only ${source ? Math.max(0, source.quantity - source.reserved) : 0} are free to move from there.` };
  return { qty };
}

// Plain words for what the database says; raw text never leaks.
export function friendlyStockError(message: string | null | undefined): string {
  const t = String(message ?? "");
  if (/below zero/i.test(t)) return "That would take the stock below zero. Nothing was changed.";
  if (/already reserved|below what is already reserved/i.test(t)) return "That would drop below what is held for open orders. Nothing was changed.";
  if (/Not enough free stock/i.test(t)) return "There is not enough free stock to move. Nothing was changed.";
  if (/location was not found/i.test(t)) return "That place could not be found.";
  if (/product was not found/i.test(t)) return "That product could not be found.";
  if (/two different/i.test(t)) return "Choose two different places.";
  return "That did not work. Nothing was changed. Please try again in a moment.";
}
export function newStockKey(): string {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `ui-${id}`.slice(0, 100);
}

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export function createLocationStockGateway(client: Pick<SupabaseClient, "rpc" | "from">): LocationStockGateway {
  const must = (result: { error: { message: string } | null }) => { if (result.error) throw new Error(result.error.message); };
  return {
    async load() {
      const [inventory, places, stock, moves] = await Promise.all([
        client.rpc("get_my_commerce_inventory"),
        client.from("commerce_locations").select("id, name, city").eq("is_active", true).order("name"),
        client.from("commerce_location_stock").select("location_id, variant_id, quantity, reserved_quantity, low_threshold"),
        client.from("commerce_location_stock_movements").select("id, location_id, variant_id, delta, quantity_after, reason, note, created_at").order("created_at", { ascending: false }).limit(50),
      ]);
      must(inventory); must(places); must(stock); must(moves);
      const items = (((inventory.data as Raw | null)?.items as Raw[] | undefined) ?? []);
      return {
        places: ((places.data as Raw[] | null) ?? []).map((r) => ({ id: text(r.id), name: text(r.name), city: text(r.city) })),
        variants: items.map((r) => ({ variantId: text(r.variant_id), label: [text(r.product_name), text(r.variant_title)].filter((p) => p && p.toLowerCase() !== "default title").join(" · ") || "Product" })),
        stock: ((stock.data as Raw[] | null) ?? []).map((r) => ({ locationId: text(r.location_id), variantId: text(r.variant_id), quantity: num(r.quantity), reserved: num(r.reserved_quantity), lowThreshold: num(r.low_threshold) })),
        movements: ((moves.data as Raw[] | null) ?? []).map((r) => ({ id: text(r.id), locationId: text(r.location_id), variantId: text(r.variant_id), delta: num(r.delta), quantityAfter: num(r.quantity_after), reason: text(r.reason), note: text(r.note), createdAt: text(r.created_at) })),
      };
    },
    async change(input) {
      if (input.kind === "count") must(await client.rpc("commerce_location_count_stock", { p_location_id: input.locationId, p_variant_id: input.variantId, p_counted: input.amount, p_note: input.note || null, p_key: input.key }));
      else must(await client.rpc("commerce_location_adjust_stock", { p_location_id: input.locationId, p_variant_id: input.variantId, p_delta: input.amount, p_reason: input.kind, p_note: input.note || null, p_key: input.key }));
    },
    async transfer(input) {
      must(await client.rpc("commerce_location_transfer_stock", { p_from_location_id: input.fromId, p_to_location_id: input.toId, p_variant_id: input.variantId, p_qty: input.qty, p_note: input.note || null, p_key: input.key }));
    },
  };
}
