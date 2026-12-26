// Offline test for the client-supplied REVIEWS path (finding F5, owner decision 2026-12-04): setup brief line -> plan.reviews -> site.config.js -> template section.
// Everything here is live source (adopted 2026-12-04). REVIEWS_ROOT lets the control run point the test at a broken throwaway copy.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const modulePath = path.resolve(process.env.REVIEWS_ROOT || ".", "supabase/functions/_shared/reviews.mjs");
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

// ---- the live hooks (adopted 2026-12-04): planner, builder and client form read from REVIEWS_ROOT (default: this repository) ----
const root = path.resolve(process.env.REVIEWS_ROOT || ".");
const rd = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const planner = rd("supabase/functions/prepare-build-plan/index.ts");
const builder = rd("supabase/functions/build-business-website/index.ts");
const portal = rd("src/pages/ClientPortal.tsx");
const brief = rd("src/lib/websiteBrief.ts");
check("the planner reads the reviews ONLY from the client's own setup field, through the parser", /reviews: parseReviews\(setupField\(setupFields, REVIEWS_LABEL\)\)/.test(planner) && /import \{ REVIEWS_LABEL, parseReviews \} from "\.\.\/_shared\/reviews\.mjs"/.test(planner));
check("the planner adds no network call or secret for reviews", !/parseReviews\([^)]*(fetch|Deno\.env)/.test(planner));
check("the builder writes the reviews through the cleaner, from the saved plan only", /\.\.\.reviewsConfigExtra\(buildPlan\.reviews\),/.test(builder) && /import \{ reviewsConfigExtra \} from "\.\.\/_shared\/reviews\.mjs"/.test(builder));
check("the form writes the reviews line into BOTH report builders (submit and preview) through the colon-safe helper", (portal.match(/`\$\{REVIEWS_LABEL\}:`/g) || []).length === 2 && (portal.match(/reviewsReportText\(reviewsText\)/g) || []).length === 2);
check("the label is on the reserved list, so a client's own text can never forge the reviews line", brief.includes('"Customer reviews (optional)"'));
check("the form field is optional, length-limited and plain text", /id="customer-reviews" maxLength=\{2400\}/.test(portal) && /\(optional\)/.test(portal) && !/dangerouslySetInnerHTML/.test(portal.slice(portal.indexOf('id="customer-reviews"') - 200, portal.indexOf('id="customer-reviews"') + 600)));
check("an existing brief is reloaded into the field (colons restored), so editing a brief never wipes the reviews", /setReviewsText\(getSetupReportValue\(setupFields, REVIEWS_LABEL\)\.replaceAll\(COLON_STAND_IN, ":"\)\)/.test(portal));
check("the form imports the shared helper the server uses", /from "\.\.\/\.\.\/supabase\/functions\/_shared\/reviews\.mjs"/.test(portal));
check("the build-plan cut keeps working with reviews: multi-page and reviews are both in the planner and builder", /choosePages\(pages, tierKey\)/.test(planner) && /templateFor\(/.test(builder));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll reviews pipeline checks passed (offline).");
process.exit(failures ? 1 : 0);
