// Offline test for the PARKED reviews section (finding F5, owner decision 2026-12-04: reviews come only from the client; with none, the section stays hidden).
// The finished change is docs/drafts/function-patches/template-reviews-section.patch. This applies it to a throwaway copy of templates/business-v1 and runs the
// real renderReviews() against a tiny fake page. If the patch is later applied for real, the same checks run on the live template.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const patchPath = path.resolve(process.env.REVIEWS_PATCH || "docs/drafts/function-patches/template-reviews-section.patch");
const liveDir = path.resolve(process.env.REVIEWS_TEMPLATE_DIR || "templates/business-v1");
const liveHas = /function renderReviews/.test(fs.readFileSync(`${liveDir}/app.js`, "utf8"));

let dir = liveDir;
if (liveHas) check("the reviews section is in the live template (patch promoted); checking the live files", true);
else {
  check("the patch file exists", fs.existsSync(patchPath));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-"));
  fs.cpSync(liveDir, `${tmp}/templates/business-v1`, { recursive: true });
  const applied = spawnSync("git", ["apply", "--unsafe-paths", `--directory=${tmp}`, patchPath], { encoding: "utf8" });
  const direct = spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" });
  check("the patch applies cleanly to the current template", direct.status === 0, (direct.stderr || "").split("\n")[0]);
  dir = `${tmp}/templates/business-v1`;
  if (applied.status !== 0) console.log(`NOTE  could not apply into the copy: ${(applied.stderr || "").split("\n")[0]}`);
  const live = fs.readFileSync(`${liveDir}/app.js`, "utf8");
  check("the live template is untouched until the owner approves (parked)", !/renderReviews/.test(live));
}
const app = fs.readFileSync(`${dir}/app.js`, "utf8");
const css = fs.readFileSync(`${dir}/styles.css`, "utf8");
const html = fs.readFileSync(`${dir}/index.html`, "utf8");

const start = app.indexOf("function renderReviews(");
const end = app.indexOf("function render()");
const fnSource = start >= 0 && end > start ? app.slice(start, end) : "";
check("renderReviews exists before render()", Boolean(fnSource));
check("the page ships with the reviews section hidden and a grid to fill", /<section[^>]*id="reviews"[^>]*\bhidden\b/.test(html) && html.includes('id="reviews-grid"') && html.includes('id="reviews-heading"'));
check("a hidden reviews section really disappears (the section style cannot override it)", /\.reviews-section\[hidden\]/.test(css));
check("the section is drawn from config.reviews, after the gallery", /reviews\s*\} = siteConfig/.test(app) && /renderGallery\(gallery\);\s*renderReviews\(reviews\);/.test(app));
check("review text is never turned into markup (only an empty-string reset of the grid is allowed)", (() => { const body = fnSource.replace("grid.innerHTML = '';", ""); return !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|https?:\/\//.test(body); })());
check("size budgets hold (app.js under 40 KB, styles.css under 60 KB)", Buffer.byteLength(app) < 40 * 1024 && Buffer.byteLength(css) < 60 * 1024);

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
  check("no reviews configured: the section stays hidden", scenario(undefined).reviews.hidden === true && scenario({}).reviews.hidden === true && scenario({ items: [] }).reviews.hidden === true);
  check("reviews without a quote or without a name are dropped; if none are left the section stays hidden", scenario({ items: [{ quote: "Great", name: "" }, { quote: "  ", name: "A" }, { name: "B" }, null, "x"] }).reviews.hidden === true);
  const ok = scenario({ items: [{ quote: " Fast and tidy. ", name: " Sam ", detail: "Dallas" }, { quote: "Lovely work", name: "Pat" }] });
  check("good reviews show the section with one card each", ok.reviews.hidden === false && ok["reviews-grid"].children.length === 2);
  check("the caption is 'name, detail' (or just the name) and the quote is trimmed", ok["reviews-grid"].children[0].children[1].textContent === "Sam, Dallas" && ok["reviews-grid"].children[0].children[0].textContent === "Fast and tidy." && ok["reviews-grid"].children[1].children[1].textContent === "Pat");
  const many = scenario({ items: Array.from({ length: 9 }, (_, i) => ({ quote: `q${i}`, name: `n${i}` })) });
  check("no more than six reviews are shown", many["reviews-grid"].children.length === 6);
  const long = scenario({ items: [{ quote: "x".repeat(900), name: "n".repeat(200), detail: "d".repeat(200) }] });
  const card = long["reviews-grid"].children[0];
  check("quote, name and detail are length-capped", card.children[0].textContent.length === 400 && card.children[1].textContent.length <= 60 + 2 + 80);
  const evil = scenario({ items: [{ quote: "<img src=x onerror=alert(1)>", name: "<b>Eve</b>" }] });
  check("markup in a review is kept as plain text, never as HTML", evil["reviews-grid"].children[0].children[0].textContent === "<img src=x onerror=alert(1)>" && evil["reviews-grid"].children[0].children[0].innerHTML === "");
  const titled = scenario({ title: "Kind words", items: [{ quote: "q", name: "n" }] });
  check("a custom heading is used, capped at 80 characters", titled["reviews-heading"].textContent === "Kind words" && scenario({ title: "t".repeat(200), items: [{ quote: "q", name: "n" }] })["reviews-heading"].textContent.length === 80);
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll template reviews checks passed (offline).");
process.exit(failures ? 1 : 0);
