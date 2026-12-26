// Finding things in a store: search, categories, price ranges, "in stock", "on sale" and sorting. Pure logic, no network and no browser calls, so every
// rule is easy to test. It works on the products the store page already has; the server is not asked again when a shopper changes a filter.
import { priceSummary, productInStock, saleInfo, type StoreProduct } from "./storeCatalog.ts";
import { maxQuery, searchStore, type StoreRequest } from "./storeSearch.ts";

export type StoreSort = "featured" | "price-low" | "price-high" | "savings" | "name" | "newest";
export type StoreFilters = { query: string; category: string; price: string; inStock: boolean; onSale: boolean; sort: StoreSort };
export type StoreCategory = { slug: string; name: string; count: number; top: string }; // top: the main category it belongs to ("" = it is one itself)
export type PriceRange = { key: string; min: number; max: number | null };

export const noFilters: StoreFilters = { query: "", category: "", price: "", inStock: false, onSale: false, sort: "featured" };
export const minProductsForFilters = 5; // a handful of products is easier to scan than to filter
export const productsPerPage = 24;

export const sortLabels: Record<StoreSort, string> = {
  featured: "Featured", "price-low": "Price: low to high", "price-high": "Price: high to low", savings: "Biggest savings", name: "Name: A to Z", newest: "Newest",
};

// ---------- categories: only what the products themselves carry (the owner's visible categories), in the owner's order. A main category counts and shows the
// products of everything under it. `parents` arrives with draft migration 51; without it every category is a main one.
const categoryPath = (product: Pick<StoreProduct, "category">) => [product.category, ...(product.category?.parents ?? [])].filter((item): item is NonNullable<typeof item> => Boolean(item?.slug && item.name)); // nearest first
export const inCategory = (product: StoreProduct, slug: string): boolean => categoryPath(product).some((item) => item.slug === slug);
export const storeCategories = (products: StoreProduct[]): StoreCategory[] => countCategories(products.map((product) => ({ category: product.category, count: 1 })));
export function countCategories(items: { category: StoreProduct["category"]; count: number }[]): StoreCategory[] {
  const found = new Map<string, StoreCategory & { order: number }>();
  for (const { category, count } of items) {
    if (!category?.slug || !category.name) continue;
    const path = categoryPath({ category });
    const top = path[path.length - 1].slug;
    for (const item of path) {
      const known = found.get(item.slug);
      if (known) known.count += count;
      else found.set(item.slug, { slug: item.slug, name: item.name, count, top: item.slug === top ? "" : top, order: Number(item.sort_order) || 0 });
    }
  }
  return [...found.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)).map(({ slug, name, count, top }) => ({ slug, name, count, top }));
}

// ---------- price ranges that fit this store: up to four round-number steps, each holding at least one product
const niceStep = (value: number): number => {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const lead = value / power;
  return (lead < 1.5 ? 1 : lead < 3.5 ? (power < 10 ? 2 : 2.5) : lead < 7.5 ? 5 : 10) * power;
};
const roundEdge = (value: number): number => { const step = Math.max(1, Math.round(niceStep(value / 4))); return Math.max(step, Math.round(value / step) * step); };
export const rangeKey = (min: number, max: number | null): string => `${min}-${max ?? ""}`;
export const priceRanges = (products: StoreProduct[]): PriceRange[] => rangesFor(products.map((product) => priceSummary(product).from).filter((price) => price > 0).sort((a, b) => a - b));
export function rangesFor(prices: number[], every = true): PriceRange[] { // lowest first; every = false: only a few marks of a big store, so an empty step cannot be told
  if (prices.length < minProductsForFilters || prices[0] === prices[prices.length - 1]) return [];
  const at = (share: number) => prices[Math.min(prices.length - 1, Math.floor(prices.length * share))];
  const edges = [...new Set([0.25, 0.5, 0.75].map((share) => roundEdge(at(share))))].sort((a, b) => a - b);
  const bounds: PriceRange[] = [0, ...edges].map((min, index, all) => { const max = index < all.length - 1 ? all[index + 1] : null; return { key: rangeKey(min, max), min, max }; });
  const filled = every ? bounds.filter((range) => prices.some((price) => inRange(price, range))) : bounds;
  return filled.length > 1 ? filled : [];
}
const inRange = (price: number, range: { min: number; max: number | null }) => price >= range.min && (range.max === null || price < range.max);
export function parseRange(key: string): PriceRange | null {
  const match = /^(\d{1,7})-(\d{1,7})?$/.exec(key);
  if (!match) return null;
  const min = Number(match[1]);
  const max = match[2] === undefined ? null : Number(match[2]);
  return max !== null && max <= min ? null : { key: rangeKey(min, max), min, max };
}
export function rangeLabel(range: PriceRange, money: (value: number) => string): string {
  if (range.max === null) return `${money(range.min)} and up`;
  return range.min === 0 ? `Under ${money(range.max)}` : `${money(range.min)} to ${money(range.max)}`;
}

// ---------- applying the filters
const savings = (product: StoreProduct): number => (saleInfo(product).onSale ? Number(product.compare_at_price) - priceSummary(product).from : 0);
const added = (product: StoreProduct): number => { const at = Date.parse(product.created_at || ""); return Number.isFinite(at) ? at : 0; };

// exact: what the shopper asked for. close: good guesses from the same search (typos, similar words), always shown under their own label.
// The buttons (category, price range, in stock, on sale) are strict for both lists.
export type StoreResults = { exact: StoreProduct[]; close: StoreProduct[]; request: StoreRequest; relaxed: boolean };
export function findProducts(products: StoreProduct[], filters: StoreFilters): StoreResults {
  const range = parseRange(filters.price);
  const keep = (product: StoreProduct) => (!filters.category || inCategory(product, filters.category))
    && (!range || inRange(priceSummary(product).from, range))
    && (!filters.inStock || productInStock(product))
    && (!filters.onSale || saleInfo(product).onSale);
  const found = searchStore(products, filters.query, keep);
  return { ...found, exact: sortProducts(found.exact, filters.sort), close: sortProducts(found.close, filters.sort) };
}

function sortProducts(list: StoreProduct[], sort: StoreSort): StoreProduct[] {
  const price = (product: StoreProduct) => priceSummary(product).from;
  // Array.sort keeps the order it was given for ties: the store's own order, or the best match first when there is a search.
  if (sort === "price-low") return list.sort((a, b) => price(a) - price(b));
  if (sort === "price-high") return list.sort((a, b) => price(b) - price(a));
  if (sort === "savings") return list.sort((a, b) => savings(b) - savings(a));
  if (sort === "name") return list.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "newest") return list.sort((a, b) => added(b) - added(a));
  return list;
}

// What the search understood besides words, in plain text: "from $10 up to $30, on sale".
export function requestLabel(request: StoreRequest, money: (value: number) => string): string {
  const price = request.min !== null && request.max !== null ? `${money(request.min)} to ${money(request.max)}` : request.max !== null ? `up to ${money(request.max)}` : request.min !== null ? `${money(request.min)} and up` : "";
  return [price, request.onSale ? "on sale" : "", request.inStock ? "in stock" : "", request.without.length ? `without ${request.without.join(" or ")}` : ""].filter(Boolean).join(", ");
}

// Only choices that would do something are offered: no "On sale" in a store with no sale, no "In stock only" when nothing is sold out.
export type FilterChoices = { categories: StoreCategory[]; ranges: PriceRange[]; onSale: boolean; inStock: boolean; sorts: StoreSort[] };
export const usefulSorts = (onSale: boolean, dated: boolean): StoreSort[] => (Object.keys(sortLabels) as StoreSort[]).filter((sort) => (sort !== "savings" || onSale) && (sort !== "newest" || dated));
export function filterChoices(products: StoreProduct[]): FilterChoices {
  const onSale = products.some((product) => saleInfo(product).onSale);
  const sorts = usefulSorts(onSale, products.some((product) => added(product) > 0));
  return { categories: storeCategories(products), ranges: priceRanges(products), onSale, inStock: products.some((product) => !productInStock(product)), sorts };
}
export const activeFilterCount = (filters: StoreFilters): number =>
  Number(Boolean(filters.query.trim())) + Number(Boolean(filters.category)) + Number(Boolean(filters.price)) + Number(filters.inStock) + Number(filters.onSale);

// ---------- the address bar: a filtered view can be shared or reloaded. Anything unknown is ignored.
export function filtersFromSearch(search: string): StoreFilters {
  const params = new URLSearchParams(search);
  const category = params.get("category") || "";
  const sort = params.get("sort") || "";
  return {
    query: (params.get("q") || "").slice(0, maxQuery),
    category: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category) ? category : "",
    price: parseRange(params.get("price") || "")?.key ?? "",
    inStock: params.get("stock") === "1",
    onSale: params.get("sale") === "1",
    sort: Object.hasOwn(sortLabels, sort) ? sort as StoreSort : "featured",
  };
}
// Keeps every other part of the address (for example ?checkout=...) as it is.
export function filtersToSearch(filters: StoreFilters, current: string): string {
  const params = new URLSearchParams(current);
  const put = (key: string, value: string) => { if (value) params.set(key, value); else params.delete(key); };
  put("q", filters.query.trim().slice(0, maxQuery));
  put("category", filters.category);
  put("price", filters.price);
  put("stock", filters.inStock ? "1" : "");
  put("sale", filters.onSale ? "1" : "");
  put("sort", filters.sort === "featured" ? "" : filters.sort);
  const text = params.toString();
  return text ? `?${text}` : "";
}

// ---------- "You may also like": same category first, then the closest price. Sold-out products are never suggested.
export function relatedProducts(product: StoreProduct, products: StoreProduct[], limit = 3): StoreProduct[] {
  const price = priceSummary(product).from;
  const distance = (other: StoreProduct) => Math.abs(priceSummary(other).from - price);
  const sameCategory = (other: StoreProduct) => Boolean(product.category?.slug && other.category?.slug === product.category.slug);
  return products.filter((other) => other.id !== product.id && productInStock(other))
    .sort((a, b) => Number(sameCategory(b)) - Number(sameCategory(a)) || distance(a) - distance(b))
    .slice(0, limit);
}
