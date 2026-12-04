// CONTROL RUN for scripts/test-reviews-pipeline.mjs (2026-12-04, live-source version). A test that cannot fail proves nothing, so this copies the reviews module, the planner, the builder
// and the client form to a throwaway folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const MOD = "supabase/functions/_shared/reviews.mjs";
const PLAN = "supabase/functions/prepare-build-plan/index.ts";
const BUILD = "supabase/functions/build-business-website/index.ts";
const PORTAL = "src/pages/ClientPortal.tsx";
const BRIEF = "src/lib/websiteBrief.ts";
const files = [MOD, PLAN, BUILD, PORTAL, BRIEF];
const mutants = [
  ["six reviews becomes sixty", MOD, `export const MAX_REVIEWS = 6;`, `export const MAX_REVIEWS = 60;`],
  ["the quote cap is raised past the limit the page uses", MOD, `export const MAX_QUOTE = 400;`, `export const MAX_QUOTE = 4000;`],
  ["the split happens at the FIRST dash instead of the last", MOD, `matches.at(-1)`, `matches.at(0)`],
  ["a hyphenated word is split like a dash", MOD, `/\\s[-–—]\\s/g`, `/[-–—]/g`],
  ["markup is no longer rejected", MOD, `/[<>]|(?:https?`, `/(?:https?`],
  ["web addresses are no longer rejected", MOD, `|www\\.|javascript:`, `|javascript:`],
  ["the form stops swapping colons (a colon would start a fake field)", MOD, `.replaceAll(":", COLON_STAND_IN)`, ``],
  ["the parser stops swapping the colon back", MOD, `.replaceAll(COLON_STAND_IN, ":")`, ``],
  ["the report's own '- ' marker is no longer ignored", MOD, `rawLine.replace(/^\\s*-\\s+/, "")`, `rawLine`],
  ["no reviews still produces a (blank) reviews section", MOD, `return items.length ? { reviews: { title: REVIEWS_TITLE, items } } : {};`, `return { reviews: { title: REVIEWS_TITLE, items } };`],
  ["the label drifts from the form's label", MOD, `export const REVIEWS_LABEL = "Customer reviews (optional)";`, `export const REVIEWS_LABEL = "Reviews";`],
  ["the planner reads some other field for reviews", PLAN, `reviews: parseReviews(setupField(setupFields, REVIEWS_LABEL))`, `reviews: parseReviews(setupField(setupFields, "Brand difference / positioning"))`],
  ["the builder writes the plan's raw reviews without cleaning them", BUILD, `...reviewsConfigExtra(buildPlan.reviews),`, `...{ reviews: buildPlan.reviews },`],
  ["the builder imports from somewhere else", BUILD, `import { reviewsConfigExtra } from "../_shared/reviews.mjs";`, `import { reviewsConfigExtra } from "../_shared/review.mjs";`],
  ["the submit report forgets the reviews line", PORTAL, "`${REVIEWS_LABEL}:`,\n        reviewsReportText(reviewsText)", "`Reviews note:`,\n        reviewsReportText(reviewsText)"],
  ["the label is not reserved (a client could forge the line)", BRIEF, `"First-version priority", "Customer reviews (optional)",`, `"First-version priority",`],
  ["the field loses its length limit", PORTAL, `id="customer-reviews" maxLength={2400}`, `id="customer-reviews"`],
  ["editing a brief wipes the reviews (nothing reloads them)", PORTAL, `setReviewsText(getSetupReportValue(setupFields, REVIEWS_LABEL).replaceAll(COLON_STAND_IN, ":"))`, `setReviewsText("")`],
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-pipeline-control-"));
function stage(index, mutant) {
  const dir = path.join(tmp, `m${index}`);
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.copyFileSync(f, path.join(dir, f)); }
  if (mutant) {
    const [, target, from, to] = mutant;
    const file = path.join(dir, target);
    const text = fs.readFileSync(file, "utf8");
    const count = text.split(from).length - 1;
    if (count !== 1) return { error: `text found ${count} times` };
    fs.writeFileSync(file, text.replace(from, () => to));
  }
  return { dir };
}
const run = (dir) => spawnSync("node", ["scripts/test-reviews-pipeline.mjs"], { encoding: "utf8", env: { ...process.env, REVIEWS_ROOT: dir } });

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
