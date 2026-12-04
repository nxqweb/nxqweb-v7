// Offline test for the client-supplied REVIEWS path (finding F5, owner decision 2026-12-04): setup brief line -> plan.reviews -> site.config.js -> template section.
// The shared module is live code; the planner and builder hooks are PARKED patches (docs/drafts/function-patches/*.reviews.patch) and are checked here by applying them to throwaway copies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const modulePath = path.resolve(process.env.REVIEWS_MODULE || "supabase/functions/_shared/reviews.mjs");
const patchDir = path.resolve(process.env.REVIEWS_PATCH_DIR || "docs/drafts/function-patches");
const mod = await import(pathToFileURL(modulePath).href);
const { REVIEWS_LABEL, COLON_STAND_IN, MAX_REVIEWS, MAX_QUOTE, parseReviews, normalizeReviews, reviewsConfigExtra, reviewsReportText } = mod;

// ---- the parser ----
const sample = parseReviews(['"Fast and tidy" - Sam, Dallas', "Great job - Pat", "no attribution here", "Fine - work - Lee", "- Bulleted quote - Ann", "<b>x</b> - Eve", "see www.example.com - Zed", "   "].join("\n"));
check("a review is 'quote - name, detail'; quote marks are removed; the detail is optional", sample[0]?.quote === "Fast and tidy" && sample[0]?.name === "Sam" && sample[0]?.detail === "Dallas" && sample[1]?.name === "Pat" && !("detail" in sample[1]));
check("a line with no attribution is skipped (we never guess who said it)", !sample.some((r) => /no attribution/.test(r.quote)));
check("the split is at the LAST spaced dash, so a dash inside the quote is kept", sample.some((r) => r.quote === "Fine - work" && r.name === "Lee"));
check("a leading '- ' (added by the report's own safety step) is ignored", sample.some((r) => r.name === "Ann" && r.quote === "Bulleted quote"));
check("markup, links and addresses are rejected", !sample.some((r) => /<|www\./.test(`${r.quote}${r.name}`)) && sample.length === 4, String(sample.length));
check("a hyphenated word is not mistaken for the dash", parseReviews("Well-built deck - Jo")[0]?.quote === "Well-built deck");
check("at most six reviews", parseReviews(Array.from({ length: 12 }, (_, i) => `Good ${i} - Name ${i}`).join("\n")).length === MAX_REVIEWS);
check("long text is cut to the limits", parseReviews(`${"q".repeat(900)} - ${"n".repeat(200)}, ${"d".repeat(200)}`).every((r) => r.quote.length === MAX_QUOTE && r.name.length <= 60 && (r.detail || "").length <= 80));
check("empty, missing or odd input gives an empty list and never throws", [undefined, null, "", 5, {}, []].every((v) => Array.isArray(parseReviews(v)) && parseReviews(v).length === 0));

// ---- the report line: a colon would start a new field, so the form swaps it ----
const report = reviewsReportText("Loved it: 5 stars - Sam: owner\n\n" + "x - y\n".repeat(10));
check("the report text has no colon and at most six lines", !report.includes(":") && report.split("\n").length === MAX_REVIEWS && report.includes(COLON_STAND_IN));
check("a colon in a review survives the round trip", parseReviews(reviewsReportText("Loved it: 5 stars - Sam"))[0]?.quote === "Loved it: 5 stars");
check("the label is the one the form and the planner share", REVIEWS_LABEL === "Customer reviews (optional)");

// ---- plan values are untrusted ----
check("a stored plan value is cleaned again before use (wrong types, markup, extra keys, too many)", (() => {
  const out = normalizeReviews([null, 5, "x", [], { quote: "ok", name: "A", admin: true }, { quote: "<i>bad</i>", name: "B" }, { quote: "no name" }, ...Array.from({ length: 9 }, (_, i) => ({ quote: `q${i}`, name: `n${i}` }))]);
  return out.length === MAX_REVIEWS && Object.keys(out[0]).sort().join() === "name,quote" && normalizeReviews("nope").length === 0;
})());
check("no reviews means no 'reviews' key at all (the template keeps the section hidden)", Object.keys(reviewsConfigExtra([])).length === 0 && Object.keys(reviewsConfigExtra(undefined)).length === 0 && reviewsConfigExtra([{ quote: "q", name: "n" }]).reviews?.items?.length === 1);

// ---- the parked hooks ----
const git = (args) => spawnSync("git", args, { encoding: "utf8" });
const plannerPatch = path.join(patchDir, "prepare-build-plan.reviews.patch");
const builderPatch = path.join(patchDir, "build-business-website.reviews.patch");
check("both patch files exist", fs.existsSync(plannerPatch) && fs.existsSync(builderPatch));
const planner = fs.existsSync(plannerPatch) ? fs.readFileSync(plannerPatch, "utf8") : "";
const builder = fs.existsSync(builderPatch) ? fs.readFileSync(builderPatch, "utf8") : "";
const added = (text) => text.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).join("\n");
check("the planner patch applies cleanly", git(["apply", "--check", plannerPatch]).status === 0);
check("the builder patch applies cleanly", git(["apply", "--check", builderPatch]).status === 0);
check("the planner reads the reviews ONLY from the client's own setup field, through the parser", /reviews: parseReviews\(setupField\(setupFields, REVIEWS_LABEL\)\)/.test(added(planner)) && /import \{ REVIEWS_LABEL, parseReviews \} from "\.\.\/_shared\/reviews\.mjs"/.test(added(planner)) && !/fetch\(|\.from\(|Deno\.env/.test(added(planner)));
check("the builder writes the reviews through the cleaner, from the saved plan only", /\.\.\.reviewsConfigExtra\(buildPlan\.reviews\),/.test(added(builder)) && /import \{ reviewsConfigExtra \} from "\.\.\/_shared\/reviews\.mjs"/.test(added(builder)) && !/fetch\(|Deno\.env/.test(added(builder)));
const liveP = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8");
const liveB = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
check("the live functions do not use reviews yet (parked until the owner approves a guarded deploy)", !/reviews\.mjs/.test(liveP) && !/reviews\.mjs/.test(liveB));
const planOrder = ["prepare-build-plan.multi-page.patch", "prepare-build-plan.reviews.patch"].map((f) => path.join(patchDir, f));
const buildOrder = ["build-business-website.multi-page.patch", "build-business-website.reviews.patch"].map((f) => path.join(patchDir, f));
function bothApply(files) {
  if (!files.every((f) => fs.existsSync(f))) return false;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reviews-order-"));
  const run = (first, second) => {
    spawnSync("git", ["init", "-q"], { cwd: tmp });
    fs.rmSync(`${tmp}/supabase`, { recursive: true, force: true });
    for (const rel of ["supabase/functions/prepare-build-plan/index.ts", "supabase/functions/build-business-website/index.ts"]) { fs.mkdirSync(path.dirname(`${tmp}/${rel}`), { recursive: true }); fs.copyFileSync(rel, `${tmp}/${rel}`); }
    return spawnSync("git", ["apply", first], { cwd: tmp }).status === 0 && spawnSync("git", ["apply", "--check", second], { cwd: tmp }).status === 0;
  };
  return run(files[0], files[1]) && run(files[1], files[0]);
}
check("the reviews planner patch and the multi-page planner patch apply together in either order", bothApply(planOrder));
check("the reviews builder patch and the multi-page builder patch apply together in either order", bothApply(buildOrder));

// ---- the parked client form (src/pages/ClientPortal.tsx, src/lib/websiteBrief.ts) ----
const formPatchPath = path.join(patchDir, "client-form-reviews.patch");
const formPatch = fs.existsSync(formPatchPath) ? fs.readFileSync(formPatchPath, "utf8") : "";
check("the form patch exists and applies cleanly", Boolean(formPatch) && git(["apply", "--check", formPatchPath]).status === 0);
const formAdded = added(formPatch);
check("the form writes the reviews line into BOTH report builders (submit and preview) through the colon-safe helper", (formAdded.match(/`\$\{REVIEWS_LABEL\}:`/g) || []).length === 2 && (formAdded.match(/reviewsReportText\(reviewsText\)/g) || []).length === 2);
check("the label is on the reserved list, so a client's own text can never forge the reviews line", /RESERVED_REPORT_LABELS|"Customer reviews \(optional\)",/.test(formAdded) && formAdded.includes('"Customer reviews (optional)"'));
check("the form field is optional, length-limited and plain text", /id="customer-reviews" maxLength=\{2400\}/.test(formAdded) && /\(optional\)/.test(formAdded) && !/dangerouslySetInnerHTML|innerHTML/.test(formAdded));
check("an existing brief is reloaded into the field (colons restored), so editing a brief never wipes the reviews", /setReviewsText\(getSetupReportValue\(setupFields, REVIEWS_LABEL\)\.replaceAll\(COLON_STAND_IN, ":"\)\)/.test(formAdded));
const liveForm = fs.readFileSync("src/pages/ClientPortal.tsx", "utf8");
check("the live portal does not show the reviews field yet (parked until the owner approves)", !/customer-reviews|reviews\.mjs/.test(liveForm));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll reviews pipeline checks passed (offline).");
process.exit(failures ? 1 : 0);
