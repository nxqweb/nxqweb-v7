// Offline checks: when the database says no for a known reason, the page says that reason in plain words (src/lib/whyNot.ts). The reasons are read from the migrations, so a changed sentence there shows up here.
import fs from "node:fs";
import { whyNot } from "../src/lib/whyNot.ts";
let failed = 0; const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed += 1; };
const own = "Could not be saved. Please try again.";
const sql = fs.readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => fs.readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
const says = [...new Set([...sql.matchAll(/raise exception\s+'((?:[^']|'')+)'/gi)].map((m) => m[1].replaceAll("''", "'").replaceAll("%", "7")))];
const rules = fs.readFileSync("src/lib/whyNot.ts", "utf8").match(/^ {2}\[\/.+?\/i,/gm).map((line) => new RegExp(line.trim().slice(2, -3), "i"));
const lost = rules.filter((rule) => !says.some((text) => rule.test(text)) && !rule.test("Monthly Commerce product limit reached (40)."));
check(`every known reason is still what the database says ${lost.join(" ")}`, rules.length > 20 && lost.length === 0);
const answers = says.map((message) => whyNot({ message }, own)).filter((text) => text !== own);
check("the plain words have no database talk in them", answers.length >= rules.length - 1 && answers.every((text) => !/lifecycle|workspace|tier\b|payload|null|constraint|%/i.test(text)));
check("anything unknown keeps the page's own sentence", ["", undefined, "null value in column \"x\" violates not-null constraint", "permission denied for table clients"].every((message) => whyNot({ message }, own) === own) && whyNot(null, own) === own);
check("the numbers of the plan are in it", /40 new products a month/.test(whyNot({ message: "Monthly Commerce product limit reached (40). Existing items can still be edited." }, own)) && /12 new photos/.test(whyNot({ message: "Monthly Commerce image limit reached (12). Existing" }, own)));
const pages = { "src/pages/ClientCommerceCategories.tsx": 2, "src/pages/ClientBusinessLocations.tsx": 4, "src/components/ClientPlanManagement.tsx": 1, "src/pages/ClientSecurityPrivacy.tsx": 1, "src/pages/ClientCommerceProducts.tsx": 1, "src/pages/ClientPortal.tsx": 2, "src/pages/ClientBusinessChanges.tsx": 2, "src/pages/ClientCommerceOrders.tsx": 1 };
check("the pages where people save things use it", Object.entries(pages).every(([file, times]) => fs.readFileSync(file, "utf8").split("whyNot(").length - 1 >= times));
if (failed) { console.error(`${failed} check(s) failed.`); process.exit(1); } console.log("All why-not checks passed.");
