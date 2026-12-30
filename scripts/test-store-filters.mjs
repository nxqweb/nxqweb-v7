// Offline test: finding things in a store (search, categories, price ranges, in stock, on sale, sorting, "you may also like") and how the page uses it.
import fs from "node:fs";
import {
  activeFilterCount, filterChoices, findProducts, filtersFromSearch, filtersToSearch, noFilters, parseRange, priceRanges, rangeLabel, relatedProducts, storeCategories,
} from "../src/lib/storeFilters.ts";
import { addLine, maxQuantityPerLine } from "../src/lib/storeCatalog.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const variant = (id, price, available = 10, title = "Default") => ({ id, title, price, available_quantity: available, inventory_policy: "deny" });
const product = (id, name, price, extra = {}) => ({ id, name, slug: id, base_price: price, variants: [variant(`${id}-v`, price, extra.available ?? 10)], ...extra });
const toys = { slug: "toys", name: "Toys", sort_order: 2 };
const beds = { slug: "beds", name: "Beds", sort_order: 1 };
const shop = [
  product("ball", "Red ball", 5, { category: toys, created_at: "2026-01-01T00:00:00Z" }),
  product("rope", "Rope toy", 9, { category: toys, created_at: "2026-03-01T00:00:00Z", available: 0 }),
  product("bed", "Crème bed", 60, { category: beds, compare_at_price: 80, created_at: "2026-02-01T00:00:00Z" }),
  product("big-bed", "Big bed", 120, { category: beds, compare_at_price: 130, short_description: "Extra soft", created_at: "2026-04-01T00:00:00Z" }),
  product("bowl", "Bowl", 20, { created_at: "2026-05-01T00:00:00Z" }),
  product("mat", "Mat", 20, {}),
];
const ids = (list) => list.map((item) => item.id).join(",");
const filterProducts = (list, filters) => findProducts(list, filters).exact;
const by = (change) => ids(filterProducts(shop, { ...noFilters, ...change }));

// ---- search and filters
check("no filters shows everything in the store's own order", by({}) === "ball,rope,bed,big-bed,bowl,mat");
check("search finds names, descriptions and categories, ignores accents and capitals, and needs every word", by({ query: "CREME" }) === "bed" && by({ query: "soft" }) === "big-bed" && by({ query: "toys" }) === "rope,ball" && by({ query: "big bed" }) === "big-bed" && by({ query: "bed zebra" }) === "");
check("search text is plain text, never a pattern", by({ query: ".*" }) === "" && by({ query: "(" }) === "");
check("category, in stock, on sale and price combine", by({ category: "beds" }) === "bed,big-bed" && by({ category: "toys", inStock: true }) === "ball" && by({ onSale: true }) === "bed,big-bed" && by({ price: "10-50" }) === "bowl,mat" && by({ category: "beds", price: "100-" }) === "big-bed");
check("a price range includes its lower end and not its upper end, so no product is in two ranges", by({ price: "5-9" }) === "ball" && by({ price: "9-20" }) === "rope");
check("sorting works and equal prices keep the store's order", by({ sort: "price-low" }) === "ball,rope,bowl,mat,bed,big-bed" && by({ sort: "price-high" }).startsWith("big-bed,bed,bowl,mat") && by({ sort: "savings" }).startsWith("bed,big-bed") && by({ sort: "name" }) === "big-bed,bowl,bed,mat,ball,rope" && by({ sort: "newest" }).startsWith("bowl,big-bed,rope"));
check("sorting never reorders the store's own list", ids(shop) === "ball,rope,bed,big-bed,bowl,mat");

// ---- which choices appear
check("categories come from the products, in the owner's order, with counts; products without one are fine", JSON.stringify(storeCategories(shop)) === JSON.stringify([{ slug: "beds", name: "Beds", count: 2, top: "" }, { slug: "toys", name: "Toys", count: 2, top: "" }]));
{ // subcategories: a main category holds the products of everything under it
  const under = (product, ...parents) => ({ ...product, category: { ...product.category, parents: parents.map((slug) => ({ slug, name: slug.toUpperCase(), sort_order: 0 })) } });
  const nested = shop.map((p) => (p.category?.slug === "toys" ? under(p, "play", "home") : p.category?.slug === "beds" ? under(p, "home") : p));
  const found = (slug) => findProducts(nested, { ...noFilters, category: slug }).exact.length;
  check("a main category counts and shows everything under it, at any depth, and a subcategory only its own", found("home") === 4 && found("play") === 2 && found("beds") === 2 && storeCategories(nested).filter((c) => !c.top).map((c) => `${c.slug}${c.count}`).join() === "home4" && storeCategories(nested).filter((c) => c.top === "home").length === 3);
  const bar = fs.readFileSync(new URL("../src/components/store/StoreFilterBar.tsx", import.meta.url), "utf8"); const page = fs.readFileSync(new URL("../src/pages/PublicCommerceStorefront.tsx", import.meta.url), "utf8");
  check("the store shows main categories first and what is inside the chosen one, and a shared filter can always be cleared", /data-testid="store-subcategories"/.test(bar) && /products\.length > 0 && activeFilterCount\(filters\) > 0/.test(page));
}
const plain = Array.from({ length: 6 }, (_, i) => product(`p${i}`, `P${i}`, 10));
const none = filterChoices(plain);
check("a store with one price, no sale, nothing sold out and no categories is offered none of those filters", none.ranges.length === 0 && !none.onSale && !none.inStock && none.categories.length === 0 && !none.sorts.includes("savings") && !none.sorts.includes("newest"));
const some = filterChoices(shop);
check("a store with sales, sold-out products and dates is offered them", some.onSale && some.inStock && some.sorts.includes("savings") && some.sorts.includes("newest"));
const everyRange = [[1, 2, 3, 4, 5, 6], [5, 9, 20, 20, 60, 120], [10, 12, 15, 18, 300, 5000], [0.5, 0.75, 1, 1.25, 2], [999, 1000, 1001, 1500, 2500, 9999]].map((prices) => {
  const list = prices.map((price, i) => product(`r${i}`, `R${i}`, price));
  const ranges = priceRanges(list);
  const hits = ranges.map((range) => filterProducts(list, { ...noFilters, price: range.key }).length);
  return ranges.length <= 4 && hits.every((n) => n > 0) && (ranges.length === 0 || hits.reduce((a, b) => a + b, 0) === prices.length) && ranges.every((r) => parseRange(r.key)?.key === r.key);
});
check("price ranges are at most four, whole numbers, never empty, and together hold every product exactly once", everyRange.every(Boolean), JSON.stringify(everyRange));
const money = (n) => `$${n}`;
check("ranges read in plain words", rangeLabel(parseRange("0-25"), money) === "Under $25" && rangeLabel(parseRange("25-50"), money) === "$25 to $50" && rangeLabel(parseRange("50-"), money) === "$50 and up");

// ---- the address bar
const set = { query: "red ball", category: "toys", price: "0-25", inStock: true, onSale: true, sort: "price-low" };
const address = filtersToSearch(set, "?theme=x");
check("filters survive a trip through the address bar and other parts of the address are kept", JSON.stringify(filtersFromSearch(address)) === JSON.stringify(set) && address.includes("theme=x") && filtersToSearch(noFilters, address) === "?theme=x" && filtersToSearch(noFilters, "") === "");
check("anything odd in the address is ignored", JSON.stringify(filtersFromSearch("?category=<b>&price=9-1&sort=constructor&stock=yes")) === JSON.stringify(noFilters) && filtersFromSearch(`?q=${"a".repeat(500)}`).query.length === 120);
check("the number of active filters does not count sorting", activeFilterCount(set) === 5 && activeFilterCount({ ...noFilters, sort: "name" }) === 0);

// ---- suggestions and quantity
check("suggestions: same category first, then the closest price, never itself and never sold out", ids(relatedProducts(shop[3], shop)) === "bed,bowl,mat" && !ids(relatedProducts(shop[0], shop, 9)).includes("rope") && !ids(relatedProducts(shop[0], shop, 9)).split(",").includes("ball"));
const three = addLine([], shop[0], shop[0].variants[0], 3);
check("several can be added at once, capped by the stock and by the per-line limit", three.cart[0].quantity === 3 && !three.capped && addLine(three.cart, shop[0], shop[0].variants[0], 9).cart[0].quantity === 10 && addLine(three.cart, shop[0], shop[0].variants[0], 9).capped && addLine([], shop[4], variant("x", 1, 100000), 100000).cart[0].quantity === maxQuantityPerLine);

// ---- the page
const page = read("src/pages/PublicCommerceStorefront.tsx");
const bar = read("src/components/store/StoreFilterBar.tsx");
const dialog = read("src/components/store/StoreProductDialog.tsx");
const css = read("src/styles/storefront-theme.css");
check("the bar appears only when there is enough to filter, and long catalogs show a page at a time", /filterBar = products\.length >= minProductsForFilters/.test(page) && /\{filterBar \? <StoreFilterBar /.test(page) && /Show more products/.test(page) && /visibleProducts\.slice\(0, pages \* productsPerPage\)/.test(page));
check("an address with filters cannot hide products in a store that has no filter bar", /wantedFilters = filterBar \|\| branding\?\.logo \? filters : noFilters;/.test(page) && /usedFilters = shelf\.total > 200 \? calmFilters : wantedFilters;/.test(page) && /findProducts\(products, usedFilters\)/.test(page));
check("an empty result offers a way back", /onClick=\{\(\) => changeFilters\(\{ \.\.\.noFilters, sort: filters\.sort \}\)\}>Show all products/.test(page));
check("chips say whether they are on, the result count is announced, and the phone button says whether it is open", (bar.match(/aria-pressed=/g) || []).length >= 5 && /<p role="status">/.test(bar) && /aria-expanded=\{open\} aria-controls="store-filter-panel"/.test(bar) && /<StoreSearchBox /.test(bar) && /aria-label="Search products"/.test(read("src/components/store/StoreSearchBox.tsx")));
check("a menu is not offered an in-stock filter", /choices\.inStock && !viewOnly/.test(bar));
check("the detail view lets a shopper pick how many, with labelled buttons, and suggests other products", /aria-label="Fewer"/.test(dialog) && /aria-label="More"/.test(dialog) && /data-testid="store-related"/.test(dialog) && /onAdd\(product, selected, count\)/.test(dialog));
check("chips are big enough to tap", /\.store-chip \{[^}]*min-height: 4\dpx/.test(css));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll store filter checks passed.");
process.exit(failures ? 1 : 0);
