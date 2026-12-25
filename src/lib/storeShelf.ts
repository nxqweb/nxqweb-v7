// Stores with many products (more than 200, draft migration 77). The first answer holds the first 48 products in full plus "shelf": the numbers behind the filter buttons.
// All products in short form are only asked for when a shopper searches, filters, sorts or wants to see more; one opened product is asked for in full.
// From then on search and filters work in the browser like in a small store, so they still cost nothing. Pure logic plus three reads; the hook is useStoreShelf.ts.
import { countCategories, rangesFor, usefulSorts, type FilterChoices } from "./storeFilters.ts";
import type { StoreProduct } from "./storeCatalog.ts";

type Category = NonNullable<StoreProduct["category"]>;
export type StoreShelf = { total: number; parts: number; onSale: boolean; soldOut: boolean; prices: number[]; categories: (Category & { count: number })[] };
type Rpc = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);

// Null: the answer already holds every product (a small store, or a database without draft 77).
export function shelfFrom(answer: unknown): StoreShelf | null {
  const shelf = record(record(answer).shelf);
  const total = Math.trunc(Number(shelf.total)) || 0;
  if (total < 1) return null;
  return {
    total,
    parts: Math.min(10, Math.max(1, Math.trunc(Number(shelf.parts)) || 1)),
    onSale: shelf.on_sale === true,
    soldOut: shelf.sold_out === true,
    prices: (Array.isArray(shelf.prices) ? shelf.prices : []).map(Number).filter((price) => Number.isFinite(price) && price > 0),
    categories: list(shelf.categories).filter((item) => typeof item.slug === "string" && typeof item.name === "string").map((item) => ({ ...(item as Category), count: Math.max(0, Number(item.count) || 0) })),
  };
}

export const shelfChoices = (shelf: StoreShelf): FilterChoices => ({
  categories: countCategories(shelf.categories.map((category) => ({ category, count: category.count }))),
  ranges: rangesFor(shelf.prices, false), onSale: shelf.onSale, inStock: shelf.soldOut, sorts: usefulSorts(shelf.onSale, true),
});

// Short rows become normal products, in the store's own order: featured first, then the last changed.
export function productsFromParts(parts: unknown[], shelf: StoreShelf): StoreProduct[] {
  const categories = new Map(shelf.categories.map((category) => [category.slug, category as Category]));
  return parts.flatMap(list).filter((row) => row.id && row.name && row.slug)
    .map((row) => ({ row, changed: Date.parse(String(row.updated_at)) || 0 }))
    .sort((a, b) => Number(b.row.featured === true) - Number(a.row.featured === true) || b.changed - a.changed || String(a.row.id).localeCompare(String(b.row.id)))
    .map(({ row }) => ({
      id: String(row.id), name: String(row.name), slug: String(row.slug), short_description: typeof row.text === "string" ? row.text : null,
      base_price: Number(row.base_price) || 0, compare_at_price: row.compare_at_price == null ? null : Number(row.compare_at_price),
      image_url: typeof row.image_url === "string" ? row.image_url : null, requires_shipping: row.requires_shipping !== false,
      category: categories.get(String(row.category)) ?? null, created_at: typeof row.created_at === "string" ? row.created_at : null,
      variants: Array.isArray(row.variants) ? row.variants as StoreProduct["variants"] : [], short: true,
    }));
}

export async function readShelf(db: Rpc, slug: string, shelf: StoreShelf): Promise<StoreProduct[] | null> {
  try {
    const answers = await Promise.all(Array.from({ length: shelf.parts }, (_, i) => db.rpc("get_public_store_shelf_part", { store_slug_value: slug, part_number: i + 1, part_count: shelf.parts })));
    return answers.some((answer) => answer.error || !Array.isArray(answer.data)) ? null : productsFromParts(answers.map((answer) => answer.data), shelf);
  } catch { return null; }
}

export async function readStoreProducts(db: Rpc, slug: string, ask: { slugs?: string[]; variants?: string[] }): Promise<StoreProduct[] | null> {
  try {
    const answer = await db.rpc("get_public_store_products", { store_slug_value: slug, product_slugs: ask.slugs ?? [], variant_ids: ask.variants ?? [] });
    return answer.error || !Array.isArray(answer.data) ? null : answer.data as StoreProduct[];
  } catch { return null; }
}

// Fresh rows for a few products put into a list. A product that was asked for and did not come back is no longer sold, so it leaves the list.
export function withFresh(products: StoreProduct[], fresh: StoreProduct[], asked: ReadonlySet<string>): StoreProduct[] {
  const byId = new Map(fresh.map((product) => [product.id, product]));
  return products.filter((product) => !asked.has(product.id) || byId.has(product.id)).map((product) => byId.get(product.id) ?? product);
}
