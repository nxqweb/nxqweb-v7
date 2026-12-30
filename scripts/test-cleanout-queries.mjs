// Guard for docs/TEST_DATA_CLEANOUT_QUERIES.md (2026-12-08): the drafted clean-out queries must stay READ-ONLY. Every sql block must be a single select statement.
import fs from "node:fs";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const doc = fs.readFileSync(process.env.CLEANOUT_DOC || "docs/TEST_DATA_CLEANOUT_QUERIES.md", "utf8");
const blocks = [...doc.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
const strip = (q) => q.replace(/--.*$/gm, "").trim();
check("the draft has its queries", blocks.length >= 5);
check("every query starts with select", blocks.every((q) => /^select\b/i.test(strip(q))));
check("no query changes or removes anything", blocks.every((q) => !/\b(delete|update|insert|drop|truncate|alter|grant|revoke|create|copy|vacuum)\b/i.test(strip(q))));
check("each block is one statement", blocks.every((q) => strip(q).replace(/;\s*$/, "").indexOf(";") === -1));
check("the file says out loud that it only looks", /only LOOKS/.test(doc) && /gated/.test(doc));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll clean-out query checks passed.");
