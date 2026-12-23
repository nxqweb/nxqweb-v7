// Tests for the one-command brand rename (scripts/lib/brand-rename.mjs, scripts/rename-brand.mjs). Offline, read-only.
// The full proof is the rehearsal (node scripts/rehearse-rename-brand.mjs): it renames a throwaway copy and runs every CI check there.
import fs from "node:fs";
import { renameBrandText, findFollowUps, validateNames, renameDaySql, PROTECTED_LITERALS, SKIP_PREFIXES, RENAME_ROOTS, GENERATED_DOCS } from "./lib/brand-rename.mjs";

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed += 1; };
const brand = JSON.parse(fs.readFileSync("brand.json", "utf8"));
const from = { company: brand.company, product: brand.product, familyPrefix: brand.familyPrefix };
const to = { company: "Lumen", product: "Lumen Studio", familyPrefix: "Lumen" };
const r = (t) => renameBrandText(t, from, to).text;

check("brand.json holds the current names the code uses", from.company && from.product && from.familyPrefix && fs.readFileSync("src/lib/appConfig.ts", "utf8").includes(`VITE_COMPANY_NAME || "${from.company}"`) && fs.readFileSync("src/lib/appConfig.ts", "utf8").includes(`VITE_PRODUCT_NAME || "${from.product}"`));
check("the product name is renamed", r(`${from.product} by ${from.company} | Premium`) === "Lumen Studio by Lumen | Premium");
check("family names keep their family word", r(`${from.familyPrefix}-Business and ${from.familyPrefix}-Multi-Location`) === "Lumen-Business and Lumen-Multi-Location");
check("a name right after a \\n escape inside a string is renamed", r(`"\\n${from.product}"`) === `"\\nLumen Studio"`);
check("CSS classes, CSS variables and data attributes are never touched", r(`className="nxq-page" style="--nxq-gold" data-nxq-theme`) === `className="nxq-page" style="--nxq-gold" data-nxq-theme`);
check("database and secret names are never touched", r("nxq_authorize_storage_upload NXQ_AUTOMATION_SOURCE_REF X-NXQ-Smoke-Phase") === "nxq_authorize_storage_upload NXQ_AUTOMATION_SOURCE_REF X-NXQ-Smoke-Phase");
check("every protected literal survives unchanged", PROTECTED_LITERALS.every((p) => r(`before ${p} after`) === `before ${p} after`));
check("saved-report markers survive inside longer text", r(`notes: NXQ WEB WEBSITE SETUP REPORT\n${from.company} review`) === "notes: NXQ WEB WEBSITE SETUP REPORT\nLumen review");
check("e-mail addresses and host names are never touched", r("NXQweb@protonmail.com nxqweb-v9-staging.netlify.app") === "NXQweb@protonmail.com nxqweb-v9-staging.netlify.app");
check("a company word with a dash and a lowercase word is renamed (\"-managed\")", r(`your ${from.company}-managed website`) === "your Lumen-managed website" && r(`${from.company}-`) === `${from.company}-`);
check("the lowercase label lookup follows the company word", r(`["${from.company.toLowerCase()} recommends", "recommend"]`) === `["lumen recommends", "recommend"]`);
check("words that only contain the name are left alone", r(`${from.company}Y ${from.company}2 _${from.company}`) === `${from.company}Y ${from.company}2 _${from.company}`);
check("a second run with the same names changes nothing (safe to repeat)", renameBrandText(r(`${from.product} ${from.company} ${from.familyPrefix}-Menu`), from, to).count === 0);
check("a name with $ or other code-breaking characters is refused", validateNames({ company: "A$B", product: "x", familyPrefix: "y" }).length > 0 && validateNames({ company: "<b>", product: "x", familyPrefix: "y" }).length > 0);
check("a normal name with a space is accepted", validateNames({ company: "Bright Wave", product: "Bright Wave Studio", familyPrefix: "Bright Wave" }).length === 0);
check("applied migrations, workflow files and SQL tests are never edited", ["supabase/migrations/", ".github/", "scripts/sql/"].every((p) => SKIP_PREFIXES.includes(p)));
check("parked draft code is renamed with the code (patches keep applying)", RENAME_ROOTS.includes("docs/drafts") && RENAME_ROOTS.includes("supabase/functions") && RENAME_ROOTS.includes("templates"));
check("generated docs that CI compares with their generator are renamed with the code", RENAME_ROOTS.includes("docs/TIER_MATRIX.md") && GENERATED_DOCS.every((d) => RENAME_ROOTS.includes(d)) && fs.readFileSync("scripts/test-tier-matrix.mjs", "utf8").includes("docs/TIER_MATRIX.md is current"));
check("the follow-up list catches e-mail addresses and host names", (() => { const f = findFollowUps("mail NXQweb@protonmail.com at nxqwebfinal.netlify.app", from); return f.some((x) => x.kind === "email address") && f.some((x) => x.kind === "host name"); })());
check("the follow-up list ignores the protected saved-report markers", !findFollowUps("NXQ WEB WEBSITE SETUP REPORT", from).some((x) => /older word/.test(x.kind)));
const cli = fs.readFileSync("scripts/rename-brand.mjs", "utf8");
check("the command is a dry run unless --apply is given", cli.includes('const apply = flag("--apply")') && cli.includes("if (apply) fs.writeFileSync"));
check("the command records each rename in brand.json history", cli.includes("history.push({ from, to"));
check("the rehearsal runs every CI check on a throwaway copy", fs.readFileSync("scripts/rehearse-rename-brand.mjs", "utf8").includes('"scripts/run-ci-parity.mjs"') && fs.readFileSync("scripts/rehearse-rename-brand.mjs", "utf8").includes("worktree"));
check("the runbook exists", fs.existsSync("docs/BRAND_RENAME_RUNBOOK.md"));
check("a name with % is refused (database messages use % placeholders)", validateNames({ company: "100% Web", product: "x", familyPrefix: "y" }).length > 0);
const daySql = renameDaySql(from, to);
check("the database rename redefines both brand helpers with the new names", daySql.includes("create or replace function public.brand_company_name()") && daySql.includes("select 'Lumen'::text") && daySql.includes("select 'Lumen Studio'::text"));
check("the database rename swaps the stored display names by prefix only", daySql.includes(`left(name, ${from.familyPrefix.length + 1}) = '${from.familyPrefix}-'`) && daySql.includes("'Lumen-' || substr(name,") && daySql.includes(`when product_name = '${from.product}' then 'Lumen Studio'`));
check("the command prints the database rename every time", cli.includes("renameDaySql(from, to)"));
const draft38 = "docs/drafts/migrations/38_brand_name_in_one_place.sql";
check("draft 38 defines both brand helpers that the database rename redefines (draft .sql files are not renamed by the code rename; the printed database rename runs after draft 38)", !fs.existsSync(draft38) || (fs.readFileSync(draft38, "utf8").includes("create or replace function public.brand_company_name()") && fs.readFileSync(draft38, "utf8").includes("create or replace function public.brand_product_name()")));

console.log(failed ? `\n${failed} brand rename check(s) failed.` : "\nAll brand rename checks passed.");
process.exit(failed ? 1 : 0);
