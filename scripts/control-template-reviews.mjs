// CONTROL RUN for scripts/test-template-reviews.mjs (2026-12-04). A test that cannot fail proves nothing, so this copies the parked patch to a throwaway file,
// breaks ONE rule inside it at a time, and demands the test goes red for each. The untouched patch must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const patch = "docs/drafts/function-patches/template-reviews-section.patch";
const original = fs.readFileSync(patch, "utf8");
const mutants = [
  ["the section is never shown even with good reviews", `section.hidden = false;`, `section.hidden = true;`],
  ["an empty list no longer stops the function", `if (!section || !grid || items.length === 0) return;`, `if (!section || !grid) return;`],
  ["a review without a name is accepted", ` && typeof item.name === 'string' && item.name.trim()`, ``],
  ["a review without a quote is accepted", `typeof item.quote === 'string' && item.quote.trim() && `, ``],
  ["more than six reviews are shown", `.slice(0, 6);`, `.slice(0, 60);`],
  ["the quote cap is removed", `item.quote.trim().slice(0, 400)`, `item.quote.trim()`],
  ["the heading cap is removed", `.slice(0, 80));`, `);`],
  ["a review is written as markup", `quote.textContent = item.quote`, `quote.innerHTML = item.quote`],
  ["a remote address appears in the review code", `card.className = 'review-card';`, `card.className = 'review-card'; card.title = 'https://example.test';`],
  ["the section ships visible (a blank 'What customers say' box on every site)", `aria-labelledby="reviews-heading" hidden>`, `aria-labelledby="reviews-heading">`],
  ["the hidden style can be overridden by the section style", `.reviews-section[hidden], `, ``],
  ["render() never draws the reviews", `renderReviews(reviews);\n`, ``],
  ["the config value is never read", `gallery, reviews } = siteConfig;`, `gallery } = siteConfig;`],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-control-"));
const run = (file) => spawnSync("node", ["scripts/test-template-reviews.mjs"], { encoding: "utf8", env: { ...process.env, REVIEWS_PATCH: file } });
const clean = path.join(tmp, "clean.patch");
fs.writeFileSync(clean, original);
let bad = 0;
const cleanRun = run(clean);
console.log(cleanRun.status === 0 ? "PASS  untouched patch: test is green" : "FAIL  untouched patch: test is not green");
if (cleanRun.status !== 0) bad += 1;
for (const [name, from, to] of mutants) {
  const count = original.split(from).length - 1;
  if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); continue; }
  const file = path.join(tmp, `m${mutants.findIndex((m) => m[0] === name)}.patch`);
  fs.writeFileSync(file, original.replace(from, () => to));
  const res = run(file);
  if (res.status === 0) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
