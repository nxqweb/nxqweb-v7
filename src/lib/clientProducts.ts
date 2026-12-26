// Owner-side helpers for "which products does this client have" (migration 312, decision G2). Pure functions plus thin rpc wrappers; all rules live in the database.
// Plain data, no imports, so a Node test can load it.

export const PRODUCT_TIER_KEYS = ["starter", "growth", "intelligence", "enterprise"] as const;
export const PRODUCT_STATUSES = ["active", "paused", "cancelled"] as const;
export type ClientProductTier = (typeof PRODUCT_TIER_KEYS)[number];
export type ClientProductStatus = (typeof PRODUCT_STATUSES)[number];

export type OwnerClientProduct = {
  product: string;
  tier: string;
  status: string;
  source: "plan" | "owner";
  note: string | null;
  updated_at: string | null;
};

export function normalizeOwnerProducts(value: unknown): OwnerClientProduct[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object" && typeof (r as Record<string, unknown>).product === "string")
    .map((r) => ({
      product: String(r.product),
      tier: typeof r.tier === "string" ? r.tier : "starter",
      status: typeof r.status === "string" ? r.status : "active",
      source: r.source === "plan" ? "plan" : "owner",
      note: typeof r.note === "string" && r.note ? r.note : null,
      updated_at: typeof r.updated_at === "string" ? r.updated_at : null,
    }));
}

// Same limits as the database (300 characters, no angle brackets), so the button is only enabled for a note the database accepts.
export function validProductNote(value: string): boolean {
  const n = value.trim();
  return n.length <= 300 && !/[<>]/.test(n);
}

export function statusWords(status: string): string {
  if (status === "active") return "On";
  if (status === "paused") return "Paused (the client cannot use it, the data is kept)";
  if (status === "cancelled") return "Cancelled";
  return status;
}

export function sourceWords(source: "plan" | "owner"): string {
  return source === "plan" ? "Follows the client's main plan" : "Set by you";
}

// Draft 66: adding a website to a client who started with a store or booking makes the website the main plan. The other product stays.
export function savedWords(saved: unknown): string {
  const moved = Boolean(saved) && typeof saved === "object" && (saved as Record<string, unknown>).website_is_main === true;
  return moved ? "Saved. The website is now this client's main plan and what they had before stays on. The monthly price did not change." : "Saved.";
}

type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

async function call(client: Rpc, fn: string, args?: Record<string, unknown>) {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data;
}

export function createClientProductsGateway(client: Rpc) {
  return {
    async list(clientId: string) { return normalizeOwnerProducts(await call(client, "owner_list_client_products", { target_client_id: clientId })); },
    set: (clientId: string, product: string, tier: string, status: string, note: string) =>
      call(client, "owner_set_client_product", { target_client_id: clientId, family_slug: product, tier_value: tier, status_value: status, note_value: note.trim() || null }),
  };
}
