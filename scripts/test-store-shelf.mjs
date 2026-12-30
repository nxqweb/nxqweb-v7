// Offline test: stores with many products. The numbers behind the filter buttons, the short list put together from its parts, and long lists in the client's own pages.
import fs from "node:fs";
import { fourAtATime } from "../src/lib/fourAtATime.ts";
import { everyRow, partSize } from "../src/lib/everyRow.ts";
import { findInList, pickFrom } from "../src/lib/shortList.ts";
import { cartOptionIds } from "../src/lib/storeCatalog.ts";
import { filterChoices, findProducts, noFilters } from "../src/lib/storeFilters.ts";
import { productsFromParts, readShelf, readStoreProducts, shelfChoices, shelfFrom, withFresh } from "../src/lib/storeShelf.ts";
import { maxProductsInWords, storeWords } from "../src/lib/clientPageWords.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

// A made-up store of 600 products, answered the way the database (draft 77) answers.
const id = (n) => `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
const categories = [{ slug: "lamps", name: "Lamps", sort_order: 1, parents: [{ slug: "home", name: "Home", sort_order: 1 }] }, { slug: "mugs", name: "Mugs", sort_order: 2, parents: [] }];
const whole = Array.from({ length: 600 }, (_, n) => ({
  id: id(n * 7_000_000), name: `Thing ${n}`, slug: `thing-${n}`, short_description: `Blue number ${n}`, base_price: n + 1, compare_at_price: n % 50 === 0 ? n + 20 : null, featured: n === 300, requires_shipping: true,
  image_url: n % 2 ? `https://example.com/${n}.jpg` : null, category: n % 3 ? categories[n % 3 - 1] : null, created_at: "2026-01-01T00:00:00Z", updated_at: new Date(Date.UTC(2026, 0, 1) - n * 60_000).toISOString(),
  variants: [{ id: `v${n}`, title: "Default", price: n + 1, available_quantity: n % 10, inventory_policy: "deny" }],
}));
const inOrder = [whole[300], ...whole.filter((product) => !product.featured)];
const row = (product) => ({ id: product.id, name: product.name, slug: product.slug, text: product.short_description, base_price: product.base_price, compare_at_price: product.compare_at_price, featured: product.featured, requires_shipping: true, image_url: product.image_url, category: product.category?.slug ?? null, created_at: product.created_at, updated_at: product.updated_at, variants: product.variants });
const answer = { store: { name: "Big" }, products: inOrder.slice(0, 48), shelf: { total: 600, parts: 3, on_sale: true, sold_out: true, prices: [1, 151, 301, 451, 600], categories: categories.map((category) => ({ ...category, count: 200 })) } };
const shelf = shelfFrom(answer);
const parts = [0, 1, 2].map((part) => whole.filter((_, n) => n % 3 === part).reverse().map(row));

check("no shelf in the answer means a small store, or a database without the new functions", [{ products: [] }, null, {}, { shelf: null }, { shelf: { total: 0 } }, { shelf: "x" }].every((value) => shelfFrom(value) === null));
check("odd shelf numbers are kept inside sane limits", (() => { const odd = shelfFrom({ shelf: { total: 300, parts: 900, prices: ["x", 5, -1], categories: [null, { slug: 1 }] } }); return odd.parts === 10 && odd.prices.join() === "5" && odd.categories.length === 0 && !odd.onSale; })());
const all = productsFromParts(parts, shelf);
check("the parts become the whole store in its own order: featured first, then the last changed", all.length === 600 && all.map((p) => p.slug).join() === inOrder.map((p) => p.slug).join());
check("the first page does not move when the whole list arrives", all.slice(0, 48).map((p) => p.id).join() === answer.products.map((p) => p.id).join());
const known = filterChoices(all), early = shelfChoices(shelf);
check("the filter buttons are the same before and after the whole list is there", JSON.stringify(known.categories) === JSON.stringify(early.categories) && known.onSale === early.onSale && known.inStock === early.inStock && known.sorts.join() === early.sorts.join(), JSON.stringify([known.categories, early.categories]));
check("search and filters give the same products as with everything loaded in full", ["thing 5", "blue", "lamps"].every((query) => findProducts(all, { ...noFilters, query }).exact.map((p) => p.id).join() === findProducts(inOrder, { ...noFilters, query }).exact.map((p) => p.id).join()));
check("short rows are marked, so an opened product is asked for in full", all.every((product) => product.short === true));

const calls = [];
const db = (fail = () => false) => ({ rpc: async (name, args) => { calls.push({ name, args }); return fail(name, args) ? { data: null, error: { message: "x" } } : { data: name === "get_public_store_shelf_part" ? parts[args.part_number - 1] : inOrder.slice(0, 2), error: null }; } });
check("every part is asked for once", (await readShelf(db(), "big", shelf)).length === 600 && calls.map((call) => call.args.part_number).join() === "1,2,3" && calls.every((call) => call.args.part_count === 3));
check("one missing part means no list at all, never a list with holes", await readShelf(db((_, args) => args.part_number === 2), "big", shelf) === null && await readShelf({ rpc: async () => { throw new Error("offline"); } }, "big", shelf) === null);
check("a few products in full: asked by address and by option", (await readStoreProducts(db(), "big", { slugs: ["thing-1"] })).length === 2 && JSON.stringify(calls.at(-1).args) === JSON.stringify({ store_slug_value: "big", product_slugs: ["thing-1"], variant_ids: [] }) && await readStoreProducts(db(() => true), "big", { slugs: ["a"] }) === null);
check("fresh products take the place of old ones, and one that is no longer sold leaves the list", (() => { const list = withFresh(all, [{ ...inOrder[0], name: "New name" }], new Set([inOrder[0].id, inOrder[1].id])); return list.length === 599 && list[0].name === "New name" && list[1].id === inOrder[2].id; })());
check("only real option ids from a remembered cart are sent", cartOptionIds(JSON.stringify([{ v: id(1), q: 1 }, { v: "'; drop", q: 1 }, null, { v: id(1), q: 2 }])).join() === id(1));
check("nothing in a broken remembered cart stops the store", ["", "{", "null", "5", null].every((raw) => Array.isArray(cartOptionIds(raw)) && cartOptionIds(raw).length === 0));

// ---- the words for readers without scripts
const words = storeWords(answer, null, null, "https://www.example.com/store/big", parts[0]);
check("AI assistants and search robots read up to 200 products of a big store, each once, and how many there really are", (words.words.match(/<h3>/g) || []).length === maxProductsInWords && new Set(words.words.match(/<h3>[^<]*/g)).size === maxProductsInWords && words.words.includes("And 400 more products") && words.head.includes('"numberOfItems":600'));
check("without the extra read the first products still go out", (storeWords(answer, null, null, "https://www.example.com/store/big").words.match(/<h3>/g) || []).length === 48);
check("a small store reads as before", !storeWords({ store: { name: "S" }, products: inOrder.slice(0, 3) }, null, null, "").words.includes("more products"));

// ---- long lists in the client's own pages
check("finding in a long list: every word, any order, no accents or capitals needed", findInList(["Crème bowl", "Red bowl", "Mug"], (x) => x, "BOWL creme").join() === "Crème bowl" && findInList(["a"], (x) => x, "  ").length === 1);
let busy = 0, most = 0, done = 0;
await fourAtATime(Array.from({ length: 50 }), async () => { busy += 1; most = Math.max(most, busy); await new Promise((next) => setTimeout(next, 1)); busy -= 1; done += 1; return true; });
let tried = 0;
await fourAtATime(Array.from({ length: 50 }), async () => { tried += 1; await Promise.resolve(); return tried < 10; });
check("many saves run four at a time, all of them, and stop when told to", most === 4 && done === 50 && tried < 16);
const live = read("src/pages/ClientCommerceLiveStore.tsx");
check("showing many at once asks first, leaves products without a price hidden, and uses the same guarded call", /window\.confirm\(makingLive/.test(live) && /matching\.filter\(\(product\) => !\(Number\(product\.base_price\) > 0\)\)/.test(live) && /set_my_commerce_product_live/.test(live));
check("the preview asks for photo links in batches, not one by one", /createSignedUrls\(/.test(read("src/pages/ClientCommercePreview.tsx")) && !/createSignedUrl\(/.test(read("src/pages/ClientCommercePreview.tsx")));

// ---------- lists that have to be complete ----------
const many = Array.from({ length: 2300 }, (_, n) => ({ id: n })); const askedFor = [];
const complete = await everyRow(async (from, to) => { askedFor.push(`${from}-${to}`); return { data: many.slice(from, Math.min(to + 1, from + partSize)), error: null }; });
check("a list over 1,000 rows is read in parts and comes back whole, each row once", new Set(complete.data).size === 2300 && complete.data.length === 2300 && askedFor.join() === "0-999,1000-1999,2000-2999", askedFor.join());
check("exactly 1,000 rows, and none at all, both end", (await everyRow(async (from) => ({ data: many.slice(0, 1000).slice(from, from + 1000), error: null }))).data.length === 1000 && (await everyRow(async () => ({ data: null, error: null }))).data.length === 0);
const half = await everyRow(async (from) => (from ? { data: null, error: { message: "gone" } } : { data: many.slice(0, 1000), error: null }));
check("a part that fails gives the error, never half a list", half.data === null && half.error.message === "gone");
check("a menu offers 200 and always keeps the one that is picked", pickFrom({ found: many }, many[2000]).length === 201 && pickFrom({ found: many }, many[2000])[0] === many[2000] && pickFrom({ found: many }, many[5]).length === 200 && pickFrom({ found: [] }, null).length === 0);
const inParts = fs.readdirSync(new URL("../src/pages/", import.meta.url)).filter((file) => /\.tsx$/.test(file)).flatMap((file) => read(`src/pages/${file}`).split("everyRow((from, to) =>").slice(1).map((part) => [file, part.split(".range(from, to)")[0]]));
const loose = inParts.filter(([, question]) => !/\.order\("(id|client_id)"\)\s*$/.test(question)).map(([file, question]) => `${file}: ${question.trim().slice(0, 80)}`);
check("every question asked in parts has a fixed order that ends with a unique column", inParts.length > 10 && loose.length === 0, `${inParts.length} questions; ${loose.join(" | ")}`);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll big store checks passed.");
process.exit(failures ? 1 : 0);
