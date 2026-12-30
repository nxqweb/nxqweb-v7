// What the signed-in client has bought (migration 312, list_my_products). Plain data, no imports, so a Node test can load it.
// "known: false" means the database could not say (the draft is not applied yet, the call failed, or the answer was junk). The portal then keeps
// today's behaviour (every switched-on card is shown) instead of hiding things a client may have paid for. Only a clear answer hides a card.
export type MyProduct = { product: string; tier: string; status: string; usable: boolean };
export type MyProducts = { known: boolean; items: MyProduct[] };

export const unknownProducts: MyProducts = { known: false, items: [] };

export function productsFromRows(rows: unknown): MyProducts {
  if (!Array.isArray(rows)) return unknownProducts;
  const items: MyProduct[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const product = typeof r.product === "string" ? r.product.trim() : "";
    if (!/^[a-z][a-z0-9_-]{0,40}$/.test(product)) continue;
    items.push({ product, tier: typeof r.tier === "string" ? r.tier : "", status: typeof r.status === "string" ? r.status : "", usable: r.usable === true });
  }
  return { known: true, items };
}

// Show a product's card? Unknown -> yes (today's behaviour). Known -> only when the product is on the account and not cancelled.
// A paused product still shows its card: the page itself explains that it is paused, which is kinder than a card that silently vanishes.
export function showsProduct(products: MyProducts, product: string): boolean {
  if (!products.known) return true;
  return products.items.some((item) => item.product === product && item.status !== "cancelled");
}
