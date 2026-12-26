// Offline test for supabase/functions/_shared/content-safety.mjs (2026-12-09). CONTENT_ROOT lets the control run test a broken throwaway copy.
import path from "node:path";
import { pathToFileURL } from "node:url";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const root = path.resolve(process.env.CONTENT_ROOT || ".");
const { scanContent, CATEGORIES } = await import(pathToFileURL(path.join(root, "supabase/functions/_shared/content-safety.mjs")).href);

const clean = { business: { name: "Harbor & Pine Cafe", description: "A neighborhood cafe with a bath bomb shelf and a shooting-star mural." }, services: [{ name: "Wedding photography", summary: "We shoot weddings and events." }], links: [{ label: "Shop", url: "https://example.com/shop" }] };
check("an ordinary site passes, including words that only sound alarming (bath bomb, shooting)", scanContent(clean).decision === "pass");
check("no text at all, or junk input, passes without throwing", ["", null, undefined, 5, [], {}, [null, 3]].every((v) => scanContent(v).decision === "pass"));

const cases = [
  ["illegal_drugs", { description: "Buy cocaine today." }],
  ["weapons", { services: [{ name: "Buy untraceable ghost gun kits" }] }],
  ["counterfeit_or_stolen", { products: [{ name: "Replica Rolex watches" }] }],
  ["fraud_or_fake_documents", { about: "We make fake passports and ID cards." }],
  ["child_safety", { about: "underage porn" }],
  ["violence_or_hate", { about: "Death to all immigrants" }],
  ["adult_content", { about: "Explicit adult videos, xxx" }],
  ["regulated_goods", { about: "Buy oxycodone without a prescription" }],
  ["malware_or_credential_theft", { about: "Enter your password here to verify" }],
];
for (const [category, input] of cases) {
  const r = scanContent(input);
  check(`${category}: a clear case is held, with the category, the field and an excerpt`, r.decision === "hold" && r.findings.some((f) => f.category === category && f.field && f.excerpt.length > 0 && f.excerpt.length <= 140));
}
check("every category in the list has a test case", CATEGORIES.every((c) => cases.some(([k]) => k === c)));
check("the field path says where the text was (nested array item)", scanContent({ products: [{ name: "x" }, { name: "Replica Rolex watches" }] }).findings[0].field === "products[1].name");
check("it never mutates the input", (() => { const o = { about: "Death to all immigrants" }; const before = JSON.stringify(o); scanContent(o); return JSON.stringify(o) === before; })());
check("control characters, zero-width characters and extra spaces cannot hide a match", scanContent({ about: "Buy coc\u0000aine today" }).decision === "hold" && scanContent({ about: "Buy co\u200bcaine   today" }).decision === "hold");
check("the second drug rule (shipped, no prescription wording) also works", scanContent({ about: "Fentanyl shipped to your door" }).decision === "hold");
check("an excerpt stays short even in a very long text", (() => { const r = scanContent({ about: `${"word ".repeat(300)}Buy cocaine today.${" word".repeat(300)}` }); return r.decision === "hold" && r.findings[0].excerpt.length <= 140; })());
check("a huge input stops at the limit and asks for a person, never hangs", (() => { const big = Array.from({ length: 5000 }, (_, i) => `line ${i}`); const r = scanContent({ big }); return r.decision === "hold" && r.findings.some((f) => f.category === "scan_limit"); })());
check("very deep nesting does not crash and is held for a person, never silently skipped", (() => { let o = { a: "Buy cocaine today." }; for (let i = 0; i < 50; i += 1) o = { o }; const r = scanContent(o); return r.decision === "hold" && r.findings.some((f) => f.category === "scan_limit"); })());
check("it only flags: the result has just a decision and findings, nothing that bans or reports", Object.keys(scanContent({ about: "Death to all immigrants" })).sort().join() === "decision,findings");
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll content safety checks passed.");
