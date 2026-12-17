// CONTROL RUN for scripts/test-template-reviews.mjs (2026-12-04, live-source version). Copies both templates' three relevant files to a throwaway folder, breaks ONE rule at a time
// (the same break in v1 and in v2), and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const versions = ["business-v1", "business-v2"];
const base = [
  ["the section is never shown even with good reviews", "app.js", `section.hidden = false;\n}\n\nfunction render() {`, `section.hidden = true;\n}\n\nfunction render() {`],
  ["an empty list no longer stops the function", "app.js", `.slice(0, 6);\n  if (!section || !grid || items.length === 0) return;`, `.slice(0, 6);\n  if (!section || !grid) return;`],
  ["a review without a name is accepted", "app.js", ` && typeof item.name === 'string' && item.name.trim()`, ``],
  ["a review without a quote is accepted", "app.js", `typeof item.quote === 'string' && item.quote.trim() && `, ``],
  ["more than six reviews are shown", "app.js", `.slice(0, 6);\n  if (!section || !grid || items.length === 0)`, `.slice(0, 60);\n  if (!section || !grid || items.length === 0)`],
  ["the quote cap is removed", "app.js", `item.quote.trim().slice(0, 400)`, `item.quote.trim()`],
  ["the heading cap is removed", "app.js", `.slice(0, 80));\n  grid.innerHTML`, `);\n  grid.innerHTML`],
  ["a review is written as markup", "app.js", `quote.textContent = item.quote`, `quote.innerHTML = item.quote`],
  ["a remote address appears in the review code", "app.js", `card.className = 'review-card';`, `card.className = 'review-card'; card.title = 'https://example.test';`],
  ["the section ships visible (a blank box on every site)", "index.html", `aria-labelledby="reviews-heading" hidden>`, `aria-labelledby="reviews-heading">`],
  ["the hidden style can be overridden by the section style", "styles.css", `.reviews-section[hidden], `, ``],
  ["render() never draws the reviews", "app.js", `renderReviews(reviews);\n`, ``],
  ["the config value is never read", "app.js", `gallery, reviews } = siteConfig;`, `gallery } = siteConfig;`],
];
const mutants = versions.flatMap((v) => base.map(([name, file, from, to]) => [`${v}: ${name}`, v, file, from, to]));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-template-control-"));
function stage(index, mutant) {
  const dir = path.join(tmp, `m${index}`);
  for (const v of versions) for (const f of ["app.js", "index.html", "styles.css"]) { const to = path.join(dir, "templates", v, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join("templates", v, f), to); }
  if (mutant) {
    const [, v, file, from, to] = mutant;
    const target = path.join(dir, "templates", v, file);
    const text = fs.readFileSync(target, "utf8");
    const count = text.split(from).length - 1;
    if (count !== 1) return { error: `text found ${count} times` };
    fs.writeFileSync(target, text.replace(from, () => to));
  }
  return { dir };
}
const run = (dir) => spawnSync("node", ["scripts/test-template-reviews.mjs"], { encoding: "utf8", env: { ...process.env, REVIEWS_ROOT: dir } });
let bad = 0;
const clean = run(stage("clean", null).dir);
console.log(clean.status === 0 ? "PASS  untouched copy: test is green" : "FAIL  untouched copy: test is not green");
if (clean.status !== 0) bad += 1;
mutants.forEach((mutant, i) => {
  const staged = stage(i, mutant);
  if (staged.error) { bad += 1; console.log(`FAIL  mutant cannot be built (${staged.error}): ${mutant[0]}`); return; }
  const res = run(staged.dir);
  if (res.status === 0) { bad += 1; console.log(`FAIL  test stayed green when: ${mutant[0]}`); } else console.log(`PASS  test went red when: ${mutant[0]}`);
});
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
