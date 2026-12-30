// Offline test (CI): the owner screen for products per client (migration 312, decision G2).
import fs from "node:fs";
import { ownerProductChoices } from "../src/lib/productCatalog.ts";
import { PRODUCT_STATUSES, PRODUCT_TIER_KEYS, createClientProductsGateway, normalizeOwnerProducts, sourceWords, statusWords, validProductNote } from "../src/lib/clientProducts.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const sql = read("supabase/migrations/312_client_products_and_booking_gate.sql");

check("bad or missing data from the database becomes an empty list, never a crash", normalizeOwnerProducts(null).length === 0 && normalizeOwnerProducts("x").length === 0 && normalizeOwnerProducts([null, 5, {}, { product: 3 }]).length === 0);
check("a row keeps its words and unknown source or missing fields get safe defaults", (() => { const r = normalizeOwnerProducts([{ product: "booking", tier: "growth", status: "paused", source: "plan", note: "n", updated_at: "t" }, { product: "business" }]); return r[0].source === "plan" && r[0].note === "n" && r[1].tier === "starter" && r[1].status === "active" && r[1].source === "owner" && r[1].note === null; })());
check("the tiers and statuses match the database check constraints", PRODUCT_TIER_KEYS.every((t) => sql.includes(`'${t}'`)) && PRODUCT_STATUSES.every((s) => sql.includes(`'${s}'`)) && PRODUCT_TIER_KEYS.length === 4 && PRODUCT_STATUSES.length === 3);
check("the note rule is the database rule (300 characters, no angle brackets)", validProductNote("") && validProductNote("a".repeat(300)) && !validProductNote("a".repeat(301)) && !validProductNote("<b>") && !validProductNote("x>") && /length\(note_value\) > 300 or note_value ~ '\[<>\]'/.test(sql));
check("plain words for status and source", /Paused/.test(statusWords("paused")) && statusWords("active") === "On" && /main plan/.test(sourceWords("plan")) && /Set by you/.test(sourceWords("owner")));

const calls = [];
const fake = { rpc: (fn, args) => { calls.push([fn, args]); return Promise.resolve({ data: fn === "owner_list_client_products" ? [{ product: "booking" }] : { ok: true }, error: null }); } };
const g = createClientProductsGateway(fake);
await g.list("c1"); await g.set("c1", "booking", "starter", "active", "  hello  "); await g.set("c1", "booking", "starter", "paused", "   ");
check("the gateway calls the two owner functions with the exact argument names migration 312 defines", calls[0][0] === "owner_list_client_products" && Object.keys(calls[0][1]).join() === "target_client_id" && calls[1][0] === "owner_set_client_product" && Object.keys(calls[1][1]).join() === "target_client_id,family_slug,tier_value,status_value,note_value" && /owner_set_client_product\(target_client_id uuid, family_slug text, tier_value text, status_value text, note_value text/.test(sql) && /owner_list_client_products\(target_client_id uuid\)/.test(sql));
check("the note is trimmed and an empty note is sent as null", calls[1][1].note_value === "hello" && calls[2][1].note_value === null);
check("a database error is shown as a readable message", await createClientProductsGateway({ rpc: () => Promise.resolve({ data: null, error: { message: "Owner access required." } }) }).list("c").then(() => false, (e) => e.message === "Owner access required."));

const page = read("src/pages/OwnerClientProducts.tsx");
const app = read("src/App.tsx");
check("the route is owner-protected and the owner menu links to it", /path === "\/owner\/client-products"\) return <OwnerProtectedRoute><OwnerClientProducts \/><\/OwnerProtectedRoute>/.test(app) && /href="\/owner\/client-products"/.test(read("src/pages/OwnerPortal.tsx")));
check("the page has a main landmark, one h1, labelled fields and no raw error from the client list", /<main/.test(page) && (page.match(/<h1>/g) || []).length === 1 && (page.match(/<label className="field">/g) || []).length >= 5 && /Could not load the client list\./.test(page));
check("a product the owner sets is explained as never overwritten by a plan change", /never overwritten when the client changes their main plan/.test(page) && /owner-managed rows are never overwritten|source = 'plan'/.test(sql));

check("pausing or cancelling asks for confirmation first, and turning a product on does not", /status !== "active" && !window\.confirm\(/.test(page));
check("quick switching between clients can never show the previous client's rows (only the newest answer is used)", /const seq = \+\+loadSeq\.current/.test(page) && /if \(seq === loadSeq\.current\) setRows\(next\)/.test(page));
const offered = (has = []) => ownerProductChoices(has).map((family) => family.slug).join();
check("only built products can be switched on, and one a client already has can still be switched off", offered() === "business,booking,commerce,membership" && offered(["menu"]).split(",").includes("menu") && /ownerProductChoices\(rows\.map/.test(page));
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll client-products screen checks passed (offline).");
process.exit(failures ? 1 : 0);
