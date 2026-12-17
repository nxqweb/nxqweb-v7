// Guard (2026-12-05): the planner may send the AI adapter as few pages as the smallest tier allows (Starter = 3: Home, Services, Contact). The adapter's request validator once demanded
// at least 4 pages, so every Starter plan failed with "AI build-plan adapter failed with HTTP 400" on staging. This test ties the two together: the adapter's minimum must not be larger
// than the smallest page list the planner can produce. It reads the adapter from ADAPTER_ROOT (default: this repo) so the control run can feed it a broken copy.
import fs from "node:fs";
import path from "node:path";
import { choosePages, TIER_PAGE_CAPS } from "../supabase/functions/_shared/multi-page.mjs";
import { suggestedPages } from "../supabase/functions/_shared/page-plan.mjs";

const root = process.env.ADAPTER_ROOT || ".";
const source = fs.readFileSync(path.join(root, "supabase/functions/generate-business-build-plan/index.ts"), "utf8");
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed += 1; };

const mins = (label) => [...source.matchAll(new RegExp(`"${label.replace(".", "\\.")}",\\s*(\\d+),\\s*(\\d+),`, "g"))].map((m) => [Number(m[1]), Number(m[2])]);
// The planner's real flow: suggestedPages(services, businessType) then choosePages(names, tier). Few and many services, a trade and a non-trade business, every tier.
const lists = Object.keys(TIER_PAGE_CAPS).flatMap((tier) => [1, 3, 5].flatMap((n) => ["plumbing", "bakery"].map((type) => choosePages(suggestedPages(Array.from({ length: n }, (_, i) => `s${i}`), type), tier).length)));
const smallest = Math.min(...lists);
const largest = Math.max(...lists);

check(`smallest page list the planner can send is ${smallest} (Starter)`, smallest === 3);
for (const label of ["input.approved_pages", "contract.allowed_pages"]) {
  const found = mins(label);
  check(`${label}: the adapter checks it exactly once`, found.length === 1);
  const [min, max] = found[0] || [Infinity, 0];
  check(`${label}: adapter minimum (${min}) is not above the smallest planner list (${smallest})`, min <= smallest);
  check(`${label}: adapter maximum (${max}) fits the largest planner list (${largest})`, max >= largest);
}
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll starter-pages adapter checks passed.");
process.exit(failed ? 1 : 0);
