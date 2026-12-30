// Turns the rows of a spreadsheet into products: finds out which column is what, puts the lines of one product together (sizes, colors), cleans prices and texts, and sets aside
// every line it is not sure about, with the reason in plain words. Knows the export files of Shopify, WooCommerce, Square and Etsy, and most lists people make themselves. Pure logic.
import { fourAtATime } from "./fourAtATime.ts";
import { findHiddenInstructions } from "../../supabase/functions/_shared/hidden-instructions.mjs";

export type Field = "name" | "price" | "sale" | "compare" | "stock" | "sku" | "category" | "option" | "short" | "description";
export type Columns = Record<Field, number[]>; // column numbers; only "option" can have more than one
export const fieldLabels: Record<Field, string> = {
  name: "Product name", price: "Price", sale: "Sale price", compare: "Old price (shown crossed out)", stock: "How many you have", sku: "Your product code (SKU)", category: "Category", option: "Size, color or other choice", short: "Short description", description: "Description",
};

export const heading = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
// Best names first. A column is taken once.
const known: Record<Field, string[]> = {
  sale: ["sale price", "discount price", "special price", "variant sale price"],
  compare: ["variant compare at price", "compare at price", "old price", "original price", "was price", "msrp", "rrp"],
  price: ["variant price", "price", "regular price", "unit price", "retail price", "selling price", "sales price", "base price", "price usd", "item price", "default price", "amount", "cost", "precio", "prix", "preis"],
  name: ["product name", "item name", "title", "name", "product", "item", "product title", "nombre", "producto", "nom", "artikel"],
  stock: ["variant inventory qty", "inventory quantity", "stock quantity", "quantity in stock", "in stock quantity", "quantity", "qty", "stock", "on hand", "inventory", "available", "total quantity", "units", "count", "how many", "cantidad"],
  sku: ["variant sku", "sku", "product code", "item code", "code", "item number", "item no", "product id", "article number", "style number", "reference handle"],
  category: ["categories", "category", "collection", "collections", "reporting category", "product type", "type", "department", "product category", "group", "categoria"],
  short: ["short description", "summary", "subtitle", "tagline"],
  description: ["body html", "description", "long description", "full description", "product description", "details", "notes", "about", "descripcion"],
  option: ["option1 value", "option2 value", "option3 value", "option 1 value", "option 2 value", "option 3 value", "attribute 1 value s", "attribute 2 value s", "attribute 3 value s", "option value 1", "option value 2", "option value 3", "variation name", "variant", "variation", "variant title", "variant name", "option", "options", "size", "color", "colour", "scent", "flavor", "flavour", "style"],
};
const extra = { group: ["handle", "url handle"], parent: ["parent"], id: ["id"], kind: ["type"], state: ["status", "published status"], pictures: ["image src", "images", "image1", "image url", "product image url", "image", "photo", "photos", "picture"], choices: ["variation 1 values"] };

// People often write a title or a date above their list: start at the line, of the first ten, that has the most column names we know.
export function fromHeadings<T extends { rows: string[][]; lines: number[] }>(sheet: T): T {
  const names = new Set([...Object.values(known).flat(), ...Object.values(extra).flat()]);
  const score = (row: string[]) => row.filter((cell) => names.has(heading(cell))).length;
  const best = sheet.rows.slice(0, 10).reduce((top, row, i) => (score(row) > score(sheet.rows[top]) ? i : top), 0);
  return { ...sheet, rows: sheet.rows.slice(best), lines: sheet.lines.slice(best) };
}

export function guessColumns(rows: string[][]): Columns {
  const heads = (rows[0] ?? []).map(heading);
  const taken = new Set<number>();
  const filled = (column: number) => rows.slice(1, 200).some((row) => row[column]);
  const columns = Object.fromEntries((Object.keys(fieldLabels) as Field[]).map((field) => [field, []])) as unknown as Columns;
  for (const field of Object.keys(known) as Field[]) {
    for (const wanted of known[field]) {
      const column = heads.findIndex((head, i) => !taken.has(i) && (head === wanted || (field === "stock" && /^(?:current|new) quantity /.test(head) && wanted === "quantity")) && filled(i));
      if (column < 0) continue;
      columns[field].push(column);
      taken.add(column);
      if (field !== "option" || !/\d/.test(wanted)) break; // only numbered option columns come in threes
    }
  }
  if (columns.sale.length && !columns.price.length) { columns.price = columns.sale; columns.sale = []; }
  return columns;
}

// ---------- cleaning
export function readPrice(value: string): number | null {
  let text = value.replace(/[\s\u00a0]/g, "").replace(/^(?:usd|cad|eur|gbp|aud|us)?[$\u20ac\u00a3]?|(?:[$\u20ac\u00a3]|usd|cad|eur|gbp|aud)$/gi, "");
  if (!/^\d[\d.,']*$/.test(text)) return null;
  text = text.replace(/'/g, "");
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) text = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, ""); // 1.299,00 and 1,299.00
  else if (comma >= 0) text = /^\d{1,3}(?:,\d{3})+$/.test(text) ? text.replace(/,/g, "") : text.replace(",", "."); // 1,299 and 12,50
  else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(text)) text = text.replace(/\./g, "");
  const price = Number(text);
  return /^\d+(?:\.\d*)?$/.test(text) && price <= 9_999_999 ? Math.round(price * 100) / 100 : null;
}
export function readStock(value: string): number | null {
  const text = value.replace(/[\s\u00a0]/g, "");
  if (!/^-?\d+(?:,\d{3})*(?:\.\d+)?$/.test(text)) return null;
  return Math.min(1_000_000, Math.max(0, Math.floor(Number(text.replace(/,/g, "")))));
}
const marks: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201d", ldquo: "\u201c", hellip: "\u2026", trade: "\u2122", reg: "\u00ae", copy: "\u00a9", deg: "\u00b0" };
export function plainText(value: string, max: number): string {
  const text = /<[a-z!/][^>]*>/i.test(value)
    ? value.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ").replace(/\s+/g, " ").replace(/<li\b[^>]*>/gi, "\n- ").replace(/<br\s*\/?>|<\/(?:p|div|h[1-6]|ul|ol|tr)>/gi, "\n").replace(/<[^>]*>/g, "")
    : value;
  return text.replace(/&(?:#(\d+)|([a-z]+));/gi, (whole, number?: string, word?: string) => (number && Number(number) <= 0x10ffff ? String.fromCodePoint(Number(number)) : marks[(word ?? "").toLowerCase()] ?? whole))
    .replace(/[ \t\u00a0]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max).trim();
}

// ---------- products
export type ImportOption = { title: string; price: number; stock: number | null; sku: string };
export type ImportProduct = { line: number; name: string; short: string; description: string; category: string[]; compareAt: number | null; options: ImportOption[] };
export type LeftOut = { line: number; name: string; why: string };
export type ImportPlan = { products: ImportProduct[]; leftOut: LeftOut[]; notes: string[] };
export type Owned = { names: Set<string>; skus: Set<string> };
const same = (value: string) => value.trim().toLowerCase();
export const ownedFrom = (products: { name: string; sku?: string | null; variants?: { sku?: string | null }[] | null }[]): Owned => ({
  names: new Set(products.map((product) => same(product.name))),
  skus: new Set(products.flatMap((product) => [product.sku, ...(product.variants ?? []).map((variant) => variant.sku)]).filter((sku): sku is string => Boolean(sku)).map(same)),
});

const maxOptions = 100;
export function planImport({ rows, lines: numbers }: { rows: string[][]; lines: number[] }, columns: Columns, owned: Owned): ImportPlan {
  const heads = (rows[0] ?? []).map(heading);
  const find = (names: string[]) => names.map((name) => heads.indexOf(name)).find((column) => column >= 0) ?? -1;
  const at = Object.fromEntries(Object.entries(extra).map(([key, names]) => [key, find(names)])) as Record<keyof typeof extra, number>;
  const cell = (row: string[], column: number | undefined) => (column === undefined || column < 0 ? "" : row[column] ?? "");
  const get = (row: string[], field: Field) => cell(row, columns[field][0]);

  // Which lines belong to one product: the same Shopify handle, a WooCommerce parent, or the same name when there is a column with sizes or colors.
  const lines = rows.slice(1).map((row, i) => ({ row, line: numbers[i + 1] ?? i + 2 }));
  const parents = new Map<string, string>();
  if (at.parent >= 0) for (const { row, line } of lines) if (!cell(row, at.parent)) { const key = `line ${line}`; if (get(row, "sku")) parents.set(same(get(row, "sku")), key); if (cell(row, at.id)) parents.set(`id:${same(cell(row, at.id))}`, key); }
  const groups = new Map<string, typeof lines>();
  for (const item of lines) {
    const handle = cell(item.row, at.group);
    const parent = same(cell(item.row, at.parent));
    const name = get(item.row, "name");
    const key = handle ? `handle ${same(handle)}` : parent ? parents.get(parent) ?? `parent ${parent}` : columns.option.length && name && at.parent < 0 ? `name ${same(name)}` : `line ${item.line}`;
    const group = groups.get(key);
    if (group) group.push(item); else groups.set(key, [item]);
  }

  const plan: ImportPlan = { products: [], leftOut: [], notes: [] };
  const usedSkus = new Set<string>();
  const usedNames = new Set<string>();
  let doubleSkus = 0;
  const listed = heads[columns.category[0] ?? -1] === "categories";
  for (const group of groups.values()) {
    const first = group[0];
    const from = (field: Field) => group.map(({ row }) => get(row, field)).find(Boolean) ?? "";
    const name = plainText(from("name"), 200).replace(/\s+/g, " ");
    const leave = (why: string, line = first.line) => plan.leftOut.push({ line, name: name || "(no name)", why });
    if (!name) { leave("It has no product name."); continue; }
    if (!/[a-z0-9]/i.test(name)) { leave("The name needs at least one letter from A to Z or a number."); continue; }
    if (at.state >= 0 && group.some(({ row }) => same(cell(row, at.state)) === "archived")) { leave("It is archived in your file."); continue; }

    const product: ImportProduct = { line: first.line, name, short: plainText(from("short"), 300).replace(/\s+/g, " "), description: plainText(from("description"), 5000), category: [], compareAt: null, options: [] };
    const category = plainText(from("category"), 300);
    if (category && !/^(?:simple|variable|variation|grouped|external|physical|uncategorized)\b/i.test(category)) {
      product.category = (listed ? category.split(",")[0] : category).split(">").map((part) => part.replace(/\s+/g, " ").trim().slice(0, 80)).filter((part) => /[a-z0-9]/i.test(part)).slice(-2);
    }
    let problem = "";
    for (const { row, line } of group) {
      const title = columns.option.map((column) => plainText(cell(row, column), 100)).filter((value) => value && !/^default(?: title)?$/i.test(value)).join(" / ").replace(/\s+/g, " ");
      const written = get(row, "price");
      if (!written && !get(row, "sale")) { if (group.length > 1) continue; problem = "It has no price."; break; } // a picture line or a WooCommerce parent: no choice of its own
      const full = written ? readPrice(written) : null;
      const sale = get(row, "sale") ? readPrice(get(row, "sale")) : null;
      if ((written && full === null) || (get(row, "sale") && sale === null)) { problem = `Line ${line}: "${(written && full === null ? written : get(row, "sale")).slice(0, 30)}" is not a price we can read.`; break; }
      const price = sale !== null && (full === null || sale < full) ? sale : full!;
      const old = Math.max(readPrice(get(row, "compare")) ?? 0, sale !== null && full !== null && sale < full ? full : 0);
      if (old > price && product.compareAt === null) product.compareAt = old;
      const amount = get(row, "stock");
      const stock = amount ? readStock(amount) : null;
      if (amount && stock === null && !/^(?:in stock|yes|unlimited|not tracked|n\/?a|-|true)$/i.test(amount)) { problem = `Line ${line}: "${amount.slice(0, 30)}" is not a number of items.`; break; }
      product.options.push({ title, price, stock, sku: get(row, "sku").slice(0, 100) });
    }
    if (!problem && product.options.length === 0) problem = "It has no price.";
    if (!problem && product.options.length > maxOptions) problem = `It has more than ${maxOptions} sizes or choices.`;
    if (problem) { leave(problem); continue; }

    const skus = product.options.map((option) => same(option.sku)).filter(Boolean);
    if (skus.some((sku) => owned.skus.has(sku)) || owned.names.has(same(name))) { leave("You already have it in your store."); continue; }
    if (usedNames.has(same(name)) && !skus.length) { leave("The same name is in your file twice."); continue; }
    if (findHiddenInstructions(`${name}\n${product.short}\n${product.description}`).length) { leave("Its text looks like it was written to a computer program instead of to a shopper. Please check it."); continue; }
    usedNames.add(same(name));
    const titles = new Set<string>();
    product.options.forEach((option, i) => {
      if (option.sku && usedSkus.has(same(option.sku))) { option.sku = ""; doubleSkus += 1; }
      if (option.sku) usedSkus.add(same(option.sku));
      if (product.options.length === 1 && !option.title) option.title = "Default";
      let title = option.title || `Option ${i + 1}`;
      for (let n = 2; titles.has(same(title)); n += 1) title = `${option.title || `Option ${i + 1}`} (${n})`;
      titles.add(same(title));
      option.title = title;
    });
    plan.products.push(product);
  }
  if (doubleSkus) plan.notes.push(`${doubleSkus} product ${doubleSkus === 1 ? "code was" : "codes were"} in the file twice. Those products come in without a code.`);
  if (plan.products.length && !columns.stock.length) plan.notes.push("There is no column that says how many you have, so these products can always be ordered. You can add stock numbers later.");
  if (at.pictures >= 0) plan.notes.push("Photos do not come along. Every photo has to pass our safety check first, so you add them on the Photos page.");
  if (at.choices >= 0 && lines.some(({ row }) => cell(row, at.choices))) plan.notes.push("Etsy puts all sizes and colors in one box, so they do not come along. Add them on the Products page.");
  return plan;
}

// The same shape the product form saves (save_my_commerce_product): always a private draft.
export function importPayload(product: ImportProduct) {
  const counted = product.options.some((option) => option.stock !== null);
  const base = Math.min(...product.options.map((option) => option.price));
  return {
    name: product.name, short_description: product.short, description: product.description, product_type: "physical", base_price: base,
    compare_at_price: product.compareAt !== null && product.compareAt > base ? String(product.compareAt) : "",
    sku: product.options.length === 1 ? product.options[0].sku : "", track_inventory: counted, requires_shipping: true, taxable: true, featured: false, seo_title: "", seo_description: "", attributes: [],
    variants: product.options.map((option) => ({ title: option.title, sku: option.sku, price: option.price, inventory_quantity: option.stock ?? 0, reserved_quantity: 0, incoming_quantity: 0, low_stock_threshold: 5, reorder_point: 5, inventory_location: "", inventory_policy: "deny", option_values: {} })),
  };
}

// ---------- bringing them in
type Rpc = { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message?: string } | null }> };
type Category = { id: string; name: string; parent_category_id?: string | null };
export type ImportResult = { saved: number; failed: ImportProduct[]; limit: boolean; uncategorized: number };
const idOf = (value: unknown) => (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string" ? (value as { id: string }).id : "");

export async function runImport(db: Rpc, products: ImportProduct[], onProgress: (done: number) => void): Promise<ImportResult> {
  const result: ImportResult = { saved: 0, failed: [], limit: false, uncategorized: 0 };
  const listed = await db.rpc("get_my_commerce_categories").then((answer) => (answer.error || !Array.isArray(answer.data) ? null : answer.data as Category[]), () => null);
  const categories = listed ? [...listed] : null; // null: could not be read, so none are made (they could end up double)
  const ids = new Map<string, string>();
  if (categories) for (const path of new Map(products.filter((product) => product.category.length).map((product) => [product.category.map(same).join(">"), product.category])).values()) {
    let parent = "";
    let whole = true;
    for (const name of path) {
      const found = categories.find((item) => same(item.name) === same(name) && (path.length === 1 || (item.parent_category_id ?? "") === parent));
      let id = found?.id ?? "";
      if (!id) {
        id = await db.rpc("save_my_commerce_category", { category_payload: { name, ...(parent ? { parent_category_id: parent } : {}) } }).then((answer) => (answer.error ? "" : idOf(answer.data)), () => "");
        if (id) categories.push({ id, name, parent_category_id: parent || null });
      }
      if (!id) { whole = false; break; }
      parent = id;
    }
    if (whole) ids.set(path.map(same).join(">"), parent);
  }
  let done = 0;
  const left = new Set(products);
  // Stores show the newest product first, so the last line goes in first and the shop opens in the order of the file.
  await fourAtATime([...products].reverse(), async (product) => {
    // No second try here: when the answer got lost, the product may be saved already. Bringing the same file in again skips what is there.
    const saved = await db.rpc("save_my_commerce_product", { product_payload: importPayload(product) }).then((answer) => answer, () => ({ data: null, error: { message: "" } }));
    if (saved.error || !idOf(saved.data)) {
      if (/product limit reached/i.test(saved.error?.message ?? "")) { result.limit = true; return false; }
    } else {
      left.delete(product);
      result.saved += 1;
      const category = ids.get(product.category.map(same).join(">"));
      const placed = category ? await db.rpc("assign_my_commerce_product_category", { product_uuid: idOf(saved.data), category_uuid: category }).then((answer) => !answer.error, () => false) : product.category.length === 0;
      if (!placed) result.uncategorized += 1;
    }
    done += 1;
    onProgress(done);
    return true;
  });
  result.failed = products.filter((product) => left.has(product));
  return result;
}
