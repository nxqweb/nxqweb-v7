// The product form: what it sends for sizes and scents, and what it says after saving a product customers can already see.
import fs from "node:fs";
import { savedWords, shownVariants, variantsToSave } from "../src/lib/productForm.ts";

let failures = 0;
function check(name, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures += 1;
}

const rows = [{ id: "a", title: "Small", is_active: true }, { id: "b", title: "Old", is_active: false }, { id: "c", title: "Big" }];
check("a switched-off choice is not shown again", shownVariants(rows).map((row) => row.id).join() === "a,c" && shownVariants(null).length === 0);
const sent = variantsToSave([{ id: "a", inventory_quantity: 7 }, { inventory_quantity: 3 }, { id: "z", inventory_quantity: 1 }], { a: 5 });
check("a known choice sends its id and the number the form was showing", sent[0].id === "a" && sent[0].inventory_quantity === 7 && sent[0].inventory_quantity_shown === 5);
check("a new choice sends no such number", !("inventory_quantity_shown" in sent[1]) && !("inventory_quantity_shown" in sent[2]));
check("a number of zero counts as shown", variantsToSave([{ id: "a" }], { a: 0 })[0].inventory_quantity_shown === 0);
check("a visible product says customers see the change", /see the change now/.test(savedWords(true, "active")));
check("when the database still hides it, the form says so and how to show it again", /hidden from your store now/.test(savedWords(true, "draft")) && /Make visible/.test(savedWords(true, undefined)));
check("a new product says it is not visible yet", /cannot see/.test(savedWords(false, "draft")));

const page = fs.readFileSync("src/pages/ClientCommerceProducts.tsx", "utf8");
check("the page uses these rules", ["savedWords(", "shownVariants(", "variantsToSave("].every((name) => page.includes(name)) && !page.includes("Nothing was published to a live storefront"));
const draft = "docs/drafts/migrations/81_edit_a_live_product.sql";
if (fs.existsSync(draft)) {
  const sql = fs.readFileSync(draft, "utf8");
  check("the database reads the shown number and keeps the address", sql.includes("inventory_quantity_shown") && !/update public\.commerce_products\s+set name = product_name,\s+slug/.test(sql));
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll product form checks passed");
process.exit(failures ? 1 : 0);
