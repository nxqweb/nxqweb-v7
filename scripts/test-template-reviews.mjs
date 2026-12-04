// Offline test for the reviews section (finding F5, owner decision 2026-12-04: reviews come only from the client; with none, the section stays hidden).
// Live in BOTH templates (v1 single page, v2 multi-page) since 2026-12-04. REVIEWS_ROOT lets the control run point the test at a broken throwaway copy.
// The real renderReviews() runs against a tiny fake page.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const root = path.resolve(process.env.REVIEWS_ROOT || ".");

for (const version of ["business-v1", "business-v2"]) {
const dir = path.join(root, "templates", version);
const tag = `[${version}] `;
const app = fs.readFileSync(`${dir}/app.js`, "utf8");
const css = fs.readFileSync(`${dir}/styles.css`, "utf8");
const html = fs.readFileSync(`${dir}/index.html`, "utf8");

const start = app.indexOf("function renderReviews(");
const end = app.indexOf("function render()");
const fnSource = start >= 0 && end > start ? app.slice(start, end) : "";
check(tag + "renderReviews exists before render()", Boolean(fnSource));
check(tag + "the page ships with the reviews section hidden and a grid to fill", /<section[^>]*id="reviews"[^>]*\bhidden\b/.test(html) && html.includes('id="reviews-grid"') && html.includes('id="reviews-heading"'));
check(tag + "a hidden reviews section really disappears (the section style cannot override it)", /\.reviews-section\[hidden\]/.test(css));
check(tag + "the section is drawn from config.reviews, after the gallery", /reviews\s*\} = siteConfig/.test(app) && /renderGallery\(gallery\);\s*renderReviews\(reviews\);/.test(app));
check(tag + "review text is never turned into markup (only an empty-string reset of the grid is allowed)", (() => { const body = fnSource.replace("grid.innerHTML = '';", ""); return !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|https?:\/\//.test(body); })());
check(tag + "size budgets hold (app.js under 40 KB, styles.css under 60 KB)", Buffer.byteLength(app) < 40 * 1024 && Buffer.byteLength(css) < 60 * 1024);

function fakePage() {
  const make = (tag) => ({ tag, children: [], hidden: false, className: "", textContent: "", _html: "", append(...nodes) { this.children.push(...nodes); }, set innerHTML(v) { this._html = v; if (v === "") this.children = []; }, get innerHTML() { return this._html; } });
  const nodes = { reviews: Object.assign(make("section"), { hidden: true }), "reviews-grid": make("div"), "reviews-heading": make("h2") };
  const ctx = { $: (id) => nodes[id] || null, text: (id, v) => { if (nodes[id]) nodes[id].textContent = v || ""; }, document: { createElement: make } };
  vm.createContext(ctx);
  vm.runInContext(`${fnSource}\nthis.renderReviews = renderReviews;`, ctx);
  return { nodes, run: (cfg) => ctx.renderReviews(cfg) };
}
function scenario(cfg) { const p = fakePage(); p.run(cfg); return p.nodes; }
if (fnSource) {
  check(tag + "no reviews configured: the section stays hidden", scenario(undefined).reviews.hidden === true && scenario({}).reviews.hidden === true && scenario({ items: [] }).reviews.hidden === true);
  check(tag + "reviews without a quote or without a name are dropped; if none are left the section stays hidden", scenario({ items: [{ quote: "Great", name: "" }, { quote: "  ", name: "A" }, { name: "B" }, null, "x"] }).reviews.hidden === true);
  const ok = scenario({ items: [{ quote: " Fast and tidy. ", name: " Sam ", detail: "Dallas" }, { quote: "Lovely work", name: "Pat" }] });
  check(tag + "good reviews show the section with one card each", ok.reviews.hidden === false && ok["reviews-grid"].children.length === 2);
  check(tag + "the caption is 'name, detail' (or just the name) and the quote is trimmed", ok["reviews-grid"].children[0].children[1].textContent === "Sam, Dallas" && ok["reviews-grid"].children[0].children[0].textContent === "Fast and tidy." && ok["reviews-grid"].children[1].children[1].textContent === "Pat");
  const many = scenario({ items: Array.from({ length: 9 }, (_, i) => ({ quote: `q${i}`, name: `n${i}` })) });
  check(tag + "no more than six reviews are shown", many["reviews-grid"].children.length === 6);
  const long = scenario({ items: [{ quote: "x".repeat(900), name: "n".repeat(200), detail: "d".repeat(200) }] });
  const card = long["reviews-grid"].children[0];
  check(tag + "quote, name and detail are length-capped", card.children[0].textContent.length === 400 && card.children[1].textContent.length <= 60 + 2 + 80);
  const evil = scenario({ items: [{ quote: "<img src=x onerror=alert(1)>", name: "<b>Eve</b>" }] });
  check(tag + "markup in a review is kept as plain text, never as HTML", evil["reviews-grid"].children[0].children[0].textContent === "<img src=x onerror=alert(1)>" && evil["reviews-grid"].children[0].children[0].innerHTML === "");
  const titled = scenario({ title: "Kind words", items: [{ quote: "q", name: "n" }] });
  check(tag + "a custom heading is used, capped at 80 characters", titled["reviews-heading"].textContent === "Kind words" && scenario({ title: "t".repeat(200), items: [{ quote: "q", name: "n" }] })["reviews-heading"].textContent.length === 80);
}
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll template reviews checks passed (offline).");
process.exit(failures ? 1 : 0);
