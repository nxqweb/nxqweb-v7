// Offline test: the planner's page list and the cut to a plan's page limit (supabase/functions/_shared/page-plan.mjs), audit finding F2, 2026-12-03.
// Proves the old behaviour really lost "Contact" (it ran the old cut on the same input), that the new cut always keeps Home and Contact, that the suggestion is unchanged,
// and that the parked patch for prepare-build-plan applies to today's function. Nothing here needs a database or a key.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { ALWAYS_KEEP, DROP_ORDER, limitPages, suggestedPages } from "../supabase/functions/_shared/page-plan.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const svc = (n) => Array.from({ length: n }, (_, i) => `Service ${i + 1}`);
const planner = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8");
const patchPath = "docs/drafts/function-patches/prepare-build-plan.page-order.patch";

// ---- the old behaviour, reproduced from the planner's own code, really lost Contact ----
const oldCut = (pages, limit) => pages.slice(0, limit);
const sixNames = suggestedPages(svc(5), "roofing company");
check("a trade business with 5 or more services is suggested six names", JSON.stringify(sixNames) === JSON.stringify(["Home", "About", "Services", "Reviews", "Service Areas", "Contact"]));
check("THE BUG: the old cut at a limit of 5 dropped Contact (this is what the audit found)", !oldCut(sixNames, 5).includes("Contact") && oldCut(sixNames, 5).join() === "Home,About,Services,Reviews,Service Areas");
check("THE FIX: the new cut at a limit of 5 keeps Contact and drops Reviews", (() => { const r = limitPages(sixNames, 5); return r.includes("Contact") && r.includes("Home") && !r.includes("Reviews") && r.length === 5; })());

// ---- the suggestion itself is unchanged: compare with the planner's own function on many inputs ----
const localFn = /function suggestedPages\(services: string\[\], businessType: string\) \{[\s\S]*?\n\}/.exec(planner)?.[0];
if (localFn) {
  const oldSuggested = new Function(`${localFn.replace(/: string\[\]|: string/g, "")}; return suggestedPages;`)();
  const types = ["", "bakery", "Roofing company", "tree service", "HVAC contractor", "plumbing", "electrician", "auto detailing", "landscaping", "house cleaning", "cafe", "salon", "ROOF"];
  let same = true;
  for (let n = 0; n <= 9; n += 1) for (const t of types) if (JSON.stringify(oldSuggested(svc(n), t)) !== JSON.stringify(suggestedPages(svc(n), t))) same = false;
  check("the suggestion is the same as the planner's own function for 0 to 9 services and 13 business types", same);
} else {
  check("(after adoption) the planner no longer keeps its own copy of the suggestion and imports the shared one", /from "\.\.\/_shared\/page-plan\.mjs"/.test(planner) && !/function suggestedPages\(/.test(planner));
}

// ---- the cut, for every list and limit the planner can produce ----
const types = ["", "bakery", "roofing", "tree service", "HVAC contractor", "cafe"];
let invariants = true; let detail = "";
for (let n = 0; n <= 8 && invariants; n += 1) for (const t of types) {
  const list = suggestedPages(svc(n), t);
  for (let limit = 1; limit <= 12; limit += 1) {
    const before = JSON.stringify(list); const r = limitPages(list, limit);
    const inOrder = r.every((p, i) => i === 0 || list.indexOf(r[i - 1]) < list.indexOf(p));
    const ok = r.length <= limit && new Set(r).size === r.length && r.every((p) => list.includes(p)) && inOrder && JSON.stringify(list) === before
      && r.includes("Home") && (limit < 2 || r.includes("Contact")) && (list.length > limit || JSON.stringify(r) === JSON.stringify(list)) && r.length === Math.min(list.length, limit);
    if (!ok) { invariants = false; detail = JSON.stringify({ n, t, limit, r }); break; }
  }
}
check("for every list and limit from 1 to 12: never longer than the limit, Home always kept, Contact kept from a limit of 2, order kept, no duplicates, nothing invented, input untouched", invariants, detail);
check("a limit at or above the list length changes nothing", [6, 7, 12, 100].every((limit) => JSON.stringify(limitPages(sixNames, limit)) === JSON.stringify(sixNames)));
check("names go in the planned order as the limit shrinks: Reviews, then Service Areas, then About, then Services", [[5, "Home,About,Services,Service Areas,Contact"], [4, "Home,About,Services,Contact"], [3, "Home,Services,Contact"], [2, "Home,Contact"], [1, "Home"]]
  .every(([limit, expected]) => limitPages(sixNames, limit).join() === expected) && DROP_ORDER.join() === "Reviews,Service Areas,About,Services" && ALWAYS_KEEP.join() === "Home,Contact");
check("the common case (a business with 3 services) is untouched at every Starter limit", ["bakery", "cafe", ""].every((t) => limitPages(suggestedPages(svc(3), t), 5).join() === "Home,About,Services,Contact"));
check("odd input is handled calmly: duplicates removed, non-names ignored, not a list gives an empty list", limitPages(["Home", "Home", "Contact", 5, null, "", "About"], 10).join() === "Home,Contact,About" && limitPages(null, 5).length === 0 && limitPages(undefined, 5).length === 0 && limitPages("Home", 5).length === 0);
check("a limit that is not a whole number of at least 1 leaves the list as it is (the planner rejects those before this)", [0, -1, 1.5, NaN, Infinity, "5", null, undefined].every((limit) => limitPages(sixNames, limit).join() === sixNames.join()));
check("names we do not know are cut after Home and Contact, never before", limitPages(["Home", "Gallery", "Contact", "Blog"], 2).join() === "Home,Contact" && limitPages(["Home", "Gallery", "Contact", "Blog"], 3).join() === "Home,Gallery,Contact");
check("the list that is passed in is never modified", (() => { const frozen = Object.freeze([...sixNames]); try { limitPages(frozen, 3); suggestedPages(Object.freeze(svc(5)), "roofing"); return true; } catch { return false; } })());

// ---- the helper itself ----
const helper = fs.readFileSync("supabase/functions/_shared/page-plan.mjs", "utf8");
check("the helper never logs, reads the environment or calls the network", !/console\./.test(helper) && !/Deno\.env/.test(helper) && !/process\.env/.test(helper) && !/\bfetch\(/.test(helper));

// ---- the parked patch ----
const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
const alreadyAdopted = !/function suggestedPages\(/.test(planner) && /limitPages\(pages, pageLimit\)/.test(planner);
check("the parked planner patch exists, touches only the planner, and applies cleanly to today's planner (checked, not applied)", alreadyAdopted || (patch.length > 0 && (patch.match(/^diff --git/gm) || []).length === 1 && /^diff --git a\/supabase\/functions\/prepare-build-plan\/index\.ts/m.test(patch) && spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0));
check("the patch removes the planner's own copy, imports the shared one and replaces the cut from the end", alreadyAdopted || (/^\+import \{ limitPages, suggestedPages \} from "\.\.\/_shared\/page-plan\.mjs";/m.test(patch) && /^-function suggestedPages\(/m.test(patch) && /^-\s+pages = pages\.slice\(0, pageLimit\);/m.test(patch) && /^\+\s+pages = limitPages\(pages, pageLimit\);/m.test(patch)));
check("today's planner is NOT patched yet (the change waits for a guarded deploy)", alreadyAdopted || (!planner.includes("page-plan.mjs") && /pages = pages\.slice\(0, pageLimit\);/.test(planner)));
check("the patch changes nothing else: it only adds the import and the cut, and removes the old copy and the old cut", (patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length) <= 3 || alreadyAdopted);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll page plan checks passed (offline).");
process.exit(failures ? 1 : 0);
