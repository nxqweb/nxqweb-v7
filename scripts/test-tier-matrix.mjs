// Offline test (CI): the tier matrix is current and the code agrees with the database table (2026-12-15).
// The table itself is pinned by the full-schema harness (scripts/sql/local-full-schema/tier-matrix.json); this test needs no database.
import fs from "node:fs";
import { LABELS, TIERS, buildTierMatrixDoc, builderTierLists, findEnforcement, ladderBreaks, readCatalog, readPinned } from "./lib/tier-matrix.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const rows = readPinned();
const enforcement = findEnforcement();
const catalog = readCatalog();

check("the pinned table has every Business tier and the Commerce storefront", TIERS.every((t) => rows.some((r) => r.family === "business" && r.tier === t)) && TIERS.every((t) => rows.some((r) => r.family === "commerce" && r.tier === t && r.feature === "commerce_storefront" && r.enabled)));
check("the plans page tiers are exactly the database tiers, in order", JSON.stringify(catalog.tiers.map((t) => t.key)) === JSON.stringify(TIERS), catalog.tiers.map((t) => t.key).join(","));
check("the catalog reader found every product family", catalog.families.length >= 8 && catalog.families.some((f) => f.slug === "booking"));
const unlabeled = [...new Set(rows.map((r) => r.feature))].filter((k) => !LABELS[k]);
check("every feature in the table has plain words", unlabeled.length === 0, unlabeled.join(", "));

// A feature the code checks but no plan has would refuse EVERY client (deny-by-default).
const deadChecks = [...enforcement.keys()].filter((k) => !rows.some((r) => r.feature === k && r.enabled));
check("every feature the code checks is on at least one plan (otherwise every client is refused)", deadChecks.length === 0, deadChecks.join(", "));
check("the checks the doc relies on are found (lead form, analytics screens, attention map, storefront, maintenance)", ["lead_capture", "advanced_analytics", "mouse_tracking", "behavior_heatmaps", "commerce_storefront", "technical_maintenance", "managed_website"].every((k) => enforcement.has(k)));

// The website builder decides tracking by tier NAME; it must agree with the table.
const builder = builderTierLists();
for (const feature of ["advanced_analytics", "mouse_tracking"]) {
  const fromTable = TIERS.filter((t) => rows.some((r) => r.family === "business" && r.tier === t && r.feature === feature && r.enabled));
  check(`the website builder's tier list for ${feature} matches the table`, JSON.stringify(builder[feature]) === JSON.stringify(fromTable), `builder ${JSON.stringify(builder[feature])} vs table ${JSON.stringify(fromTable)}`);
}

// "Everything in the plan below": known breaks stay visible until draft 26 is promoted; any NEW break fails.
const knownBreaks = [
  "business/competitor_opportunities: Growth has it, Intelligence does not", "business/competitor_opportunities: Growth has it, Enterprise does not",
  "business/lead_scoring_basic: Growth has it, Intelligence does not", "business/lead_scoring_basic: Growth has it, Enterprise does not",
];
const promoted26 = fs.readdirSync("supabase/migrations").some((f) => /tier_ladder_fix/.test(f));
const breaks = ladderBreaks(rows);
check(promoted26 ? "draft 26 is promoted: the ladder has no breaks (re-pin the table with NXQ_WRITE_TIER_MATRIX=1)" : "no NEW 'everything in the plan below' break (the 4 known ones wait for draft 26)", promoted26 ? breaks.length === 0 : JSON.stringify(breaks.sort()) === JSON.stringify([...knownBreaks].sort()), breaks.filter((b) => promoted26 || !knownBreaks.includes(b)).join("; "));
check("draft 26 exists while the breaks are open", promoted26 || fs.existsSync("docs/drafts/migrations/26_tier_ladder_fix.sql"));

// The doc is generated; stale means someone changed the table, the code or the catalog without regenerating.
const doc = buildTierMatrixDoc({ rows, enforcement, catalog });
check("docs/TIER_MATRIX.md is current (node scripts/tier-matrix.mjs --write)", fs.existsSync("docs/TIER_MATRIX.md") && fs.readFileSync("docs/TIER_MATRIX.md", "utf8") === doc);
check("the doc carries no prices or margins (public repository rule)", !/\$\s?\d|margin|price_cents|monthly_price/i.test(doc));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll tier matrix checks passed (offline).");
process.exit(failures ? 1 : 0);
