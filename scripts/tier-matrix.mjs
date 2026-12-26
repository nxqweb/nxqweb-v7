// Writes docs/TIER_MATRIX.md: what each product and plan unlocks, from the pinned database table, with where each rule is checked in code.
// Usage: node scripts/tier-matrix.mjs           prints where the doc would differ (nothing written)
//        node scripts/tier-matrix.mjs --write   writes the doc
// After a migration changes what a tier gets: run the full-schema test with NXQ_WRITE_TIER_MATRIX=1 first (it re-pins the table), then --write.
import fs from "node:fs";
import { buildTierMatrixDoc, findEnforcement, readCatalog, readPinned } from "./lib/tier-matrix.mjs";

const doc = buildTierMatrixDoc({ rows: readPinned(), enforcement: findEnforcement(), catalog: readCatalog() });
const file = "docs/TIER_MATRIX.md";
if (process.argv.includes("--write")) { fs.writeFileSync(file, doc); console.log(`Wrote ${file} (${doc.split("\n").length} lines).`); }
else console.log(fs.existsSync(file) && fs.readFileSync(file, "utf8") === doc ? `${file} is current.` : `${file} is out of date: run node scripts/tier-matrix.mjs --write`);
