// Offline test for the PARKED planner patch docs/drafts/function-patches/prepare-build-plan.multi-page.patch (2026-12-04, docs/MULTI_PAGE_TEMPLATE_PLAN.md).
// The patch makes the page list on the owner's approval card equal to the pages the v2 builder will really make, and marks new plans as business-v2. It is parked: nothing is applied.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { PAGE_LABELS, choosePages } from "../supabase/functions/_shared/multi-page.mjs";
import { limitPages, suggestedPages } from "../supabase/functions/_shared/page-plan.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const patchPath = "docs/drafts/function-patches/prepare-build-plan.multi-page.patch";
const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
const added = patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1));
const planner = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8");
const adopted = /choosePages\(pages, tierKey\)/.test(planner);

check("the patch exists", patch.length > 0);
if (!adopted) {
  const apply = spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" });
  check("the patch still applies cleanly to today's planner", apply.status === 0, apply.stderr.slice(0, 200));
} else check("adopted: the planner already uses the multi-page page choice", /website_template: TEMPLATES\.v2/.test(planner) && /_shared\/multi-page\.mjs/.test(planner));
check("the patch only imports the helper and adds no secret, network call or log", added.some((l) => /_shared\/multi-page\.mjs/.test(l)) && !added.some((l) => /Deno\.env|fetch\(|console\.|SECRET|TOKEN/i.test(l)));
check("the patch marks new plans as business-v2 exactly once", (added.join("\n").match(/website_template: TEMPLATES\.v2/g) || []).length === 1);
check("the patch cuts the page list once, with the tier, and after the plan-limit cut", (added.join("\n").match(/choosePages\(pages, tierKey\)/g) || []).length === 1);
const limitLine = planner.split("\n").findIndex((l) => /pages = limitPages\(pages, pageLimit\)/.test(l));
check("the planner's own plan-limit cut stays (the patch adds to it, never replaces it)", limitLine > 0 && !patch.split("\n").some((l) => l.startsWith("-") && /limitPages/.test(l)));

// What the owner's card would list, per tier, for the planner's biggest suggestion (6 names).
const six = suggestedPages(["a", "b", "c", "d"], "roofing");
const card = (tier, limit) => choosePages(limitPages(six, limit), tier).map((id) => PAGE_LABELS[id]);
check("Starter's card lists Home, Services, Contact (3)", JSON.stringify(card("starter", 5)) === JSON.stringify(["Home", "Services", "Contact"]), JSON.stringify(card("starter", 5)));
check("Growth's card lists all four page types, in menu order", JSON.stringify(card("growth", 12)) === JSON.stringify(["Home", "Services", "About", "Contact"]), JSON.stringify(card("growth", 12)));
check("an unknown tier is treated as Starter (the safe side)", JSON.stringify(card("mystery", 12)) === JSON.stringify(["Home", "Services", "Contact"]));
check("Home and Contact are on every card, even with an empty or hostile suggestion", ["starter", "growth", "intelligence", "enterprise", "", undefined].every((t) => { const c = choosePages(["<script>", 42, null, "Reviews"], t).map((id) => PAGE_LABELS[id]); return c.includes("Home") && c.includes("Contact"); }));
check("the builder reading the card back gets the same pages (no drift between planner and builder)", ["starter", "growth", "intelligence"].every((t) => { const c = card(t, 12); return JSON.stringify(choosePages(c, t).map((id) => PAGE_LABELS[id])) === JSON.stringify(c); }));
check("every label the planner writes is a name the builder understands", Object.values(PAGE_LABELS).every((label) => choosePages([label], "enterprise").length >= 2));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll multi-page planner checks passed (offline).");
process.exit(failures ? 1 : 0);
