// CONTROL RUN for scripts/test-reviews-pipeline.mjs (2026-12-04). A test that cannot fail proves nothing, so this copies the reviews module and the two parked patches to
// a throwaway folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const modFile = "supabase/functions/_shared/reviews.mjs";
const patchFiles = ["prepare-build-plan.reviews.patch", "build-business-website.reviews.patch", "client-form-reviews.patch", "prepare-build-plan.multi-page.patch", "build-business-website.multi-page.patch"];
const patchDir = "docs/drafts/function-patches";
// [name, "module" | patch file name, from, to]
const mutants = [
  ["six reviews becomes sixty", "module", `export const MAX_REVIEWS = 6;`, `export const MAX_REVIEWS = 60;`],
  ["the quote cap is raised past the limit the page uses", "module", `export const MAX_QUOTE = 400;`, `export const MAX_QUOTE = 4000;`],
  ["the split happens at the FIRST dash instead of the last", "module", `matches.at(-1)`, `matches.at(0)`],
  ["a hyphenated word is split like a dash", "module", `/\\s[-\u2013\u2014]\\s/g`, `/[-\u2013\u2014]/g`],
  ["markup is no longer rejected", "module", `/[<>]|(?:https?`, `/(?:https?`],
  ["web addresses are no longer rejected", "module", `|www\\.|javascript:`, `|javascript:`],
  ["the form stops swapping colons (a colon would start a fake field)", "module", `.replaceAll(":", COLON_STAND_IN)`, ``],
  ["the parser stops swapping the colon back", "module", `.replaceAll(COLON_STAND_IN, ":")`, ``],
  ["the report's own '- ' marker is no longer ignored", "module", `rawLine.replace(/^\\s*-\\s+/, "")`, `rawLine`],
  ["no reviews still produces a (blank) reviews section", "module", `return items.length ? { reviews: { title: REVIEWS_TITLE, items } } : {};`, `return { reviews: { title: REVIEWS_TITLE, items } };`],
  ["the label drifts from the form's label", "module", `export const REVIEWS_LABEL = "Customer reviews (optional)";`, `export const REVIEWS_LABEL = "Reviews";`],
  ["the planner reads some other field for reviews", "prepare-build-plan.reviews.patch", `setupField(setupFields, REVIEWS_LABEL)) };`, `setupField(setupFields, "Brand difference / positioning")) };`],
  ["the planner patch makes a network call", "prepare-build-plan.reviews.patch", `// Reviews the client typed`, `// fetch(x) Reviews the client typed`],
  ["the builder writes the plan's raw reviews without cleaning them", "build-business-website.reviews.patch", `...reviewsConfigExtra(buildPlan.reviews),`, `...{ reviews: buildPlan.reviews },`],
  ["the builder imports from somewhere else", "build-business-website.reviews.patch", `import { reviewsConfigExtra } from "../_shared/reviews.mjs";`, `import { reviewsConfigExtra } from "../_shared/review.mjs";`],
  ["the submit report forgets the reviews line", "client-form-reviews.patch", "`${REVIEWS_LABEL}:`,\n+        reviewsReportText(reviewsText)", "`Reviews note:`,\n+        reviewsReportText(reviewsText)"],
  ["the label is not reserved (a client could forge the line)", "client-form-reviews.patch", `"First-version priority", "Customer reviews (optional)",`, `"First-version priority",`],
  ["the field loses its length limit", "client-form-reviews.patch", `id="customer-reviews" maxLength={2400}`, `id="customer-reviews"`],
  ["editing a brief wipes the reviews (nothing reloads them)", "client-form-reviews.patch", `setReviewsText(getSetupReportValue(setupFields, REVIEWS_LABEL).replaceAll(COLON_STAND_IN, ":"))`, `setReviewsText("")`],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-pipeline-control-"));
function stage(index, mutant) {
  const dir = path.join(tmp, `m${index}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(modFile, path.join(dir, "reviews.mjs"));
  for (const f of patchFiles) fs.copyFileSync(path.join(patchDir, f), path.join(dir, f));
  if (mutant) {
    const [, target, from, to] = mutant;
    const file = path.join(dir, target === "module" ? "reviews.mjs" : target);
    const text = fs.readFileSync(file, "utf8");
    const count = text.split(from).length - 1;
    if (count !== 1) return { error: `text found ${count} times` };
    fs.writeFileSync(file, text.replace(from, () => to));
  }
  return { dir };
}
const run = (dir) => spawnSync("node", ["scripts/test-reviews-pipeline.mjs"], { encoding: "utf8", env: { ...process.env, REVIEWS_MODULE: path.join(dir, "reviews.mjs"), REVIEWS_PATCH_DIR: dir } });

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
