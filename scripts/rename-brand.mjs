// One-command brand rename. Reads the current names from brand.json and renames the CUSTOMER-FACING brand everywhere it is safe to.
// Dry run first (changes nothing):   node scripts/rename-brand.mjs --company "New Name"
// Then apply:                        node scripts/rename-brand.mjs --company "New Name" --apply
// Optional: --product "New Name Web" (default "<company>-Web"), --family-prefix "New Name" (default: the company), --include-docs (also rename in docs/).
// After --apply: run `npm run test:ci-parity`, read the follow-up list it prints, and see docs/BRAND_RENAME_RUNBOOK.md for the steps outside the code.
// Rules (what is and is not renamed, and why) live in scripts/lib/brand-rename.mjs.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { RENAME_ROOTS, DOCS_ROOT, SKIP_PREFIXES, TEXT_EXTENSIONS, renameBrandText, findFollowUps, validateNames, renameDaySql } from "./lib/brand-rename.mjs";

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : undefined; };
const root = process.cwd();
const brandFile = path.join(root, "brand.json");
if (!fs.existsSync(brandFile)) { console.error("brand.json not found. Run this from the repository root."); process.exit(2); }
const brand = JSON.parse(fs.readFileSync(brandFile, "utf8"));
const from = { company: brand.company, product: brand.product, familyPrefix: brand.familyPrefix };

const company = value("--company");
if (!company) {
  console.log(`Current brand: company "${from.company}", product "${from.product}", family names "${from.familyPrefix}-Business" and so on.`);
  console.log(`Usage: node scripts/rename-brand.mjs --company "New Name" [--product "New Name Web"] [--family-prefix "New Name"] [--include-docs] [--apply]`);
  process.exit(0);
}
const to = { company, product: value("--product") ?? `${company}-Web`, familyPrefix: value("--family-prefix") ?? company };
const problems = validateNames(to);
if (problems.length) { console.error(`Cannot rename: ${problems.join("; ")}.`); process.exit(2); }
if (to.company === from.company && to.product === from.product && to.familyPrefix === from.familyPrefix) { console.log("Those are already the current names. Nothing to do."); process.exit(0); }
const apply = flag("--apply");
const roots = flag("--include-docs") ? [...RENAME_ROOTS, DOCS_ROOT] : RENAME_ROOTS;

const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
if (listed.status !== 0) { console.error("git ls-files failed; run this inside the repository."); process.exit(2); }
const allFiles = listed.stdout.split("\n").filter(Boolean).filter((f) => fs.existsSync(path.join(root, f)));
const isText = (f) => TEXT_EXTENSIONS.has(path.extname(f).toLowerCase()) || f === "README.md";
const skipped = (f) => SKIP_PREFIXES.some((p) => f === p || f.startsWith(p));
const inRoots = (f) => roots.some((r) => f === r || f.startsWith(`${r}/`));

const changes = [];
let total = 0;
for (const file of allFiles) {
  if (!inRoots(file) || skipped(file) || !isText(file)) continue;
  const before = fs.readFileSync(path.join(root, file), "utf8");
  const { text, count } = renameBrandText(before, from, to);
  if (!count) continue;
  changes.push({ file, count });
  total += count;
  if (apply) fs.writeFileSync(path.join(root, file), text);
}

console.log(`${apply ? "RENAMED" : "DRY RUN (nothing changed)"}: "${from.company}" -> "${to.company}", "${from.product}" -> "${to.product}", "${from.familyPrefix}-Business" -> "${to.familyPrefix}-Business".`);
console.log(`${total} replacement(s) in ${changes.length} file(s).`);
const byArea = new Map();
for (const c of changes) { const area = c.file.split("/").slice(0, c.file.startsWith("supabase/") ? 2 : 1).join("/"); byArea.set(area, (byArea.get(area) ?? 0) + c.count); }
for (const [area, n] of [...byArea].sort((a, b) => b[1] - a[1])) console.log(`  ${area}: ${n}`);
if (flag("--list")) for (const c of changes) console.log(`    ${c.count}\t${c.file}`);

// Follow-up report: what the rename deliberately left alone, so nothing is forgotten.
const followUps = new Map();
const note = (key, file) => { if (!followUps.has(key)) followUps.set(key, new Set()); followUps.get(key).add(file); };
for (const file of allFiles) {
  if (!isText(file) && !file.endsWith(".sql") && !file.endsWith(".yml")) continue;
  if (file.startsWith("node_modules/") || file.startsWith("dist/") || file === "package-lock.json") continue;
  const text = fs.readFileSync(path.join(root, file), "utf8");
  if (file.startsWith("supabase/migrations/") && text.includes(from.company)) note("Stored names and messages in the database (applied migrations are history; renaming them needs ONE new migration, a gated step)", file);
  if (file.startsWith(".github/") && text.includes(from.company)) note("Workflow display names (a gated change to .github/workflows; optional, customers never see them)", file);
  if (!inRoots(file) || skipped(file)) continue;
  const customerFacing = /^(src|templates|public|supabase\/functions)\//.test(file) || file === "index.html";
  for (const f of findFollowUps(apply ? text : renameBrandText(text, from, to).text, from, { customerFacing })) note(`${f.kind}: ${f.value}`, file);
}
const imageHints = allFiles.filter((f) => /^(public|templates)\//.test(f) && !f.startsWith("public/examples/") && /\.(svg|png|jpe?g|webp|ico|gif|avif)$/i.test(f) && /(favicon|logo|brand|icon|nxq|og-|social)/i.test(f));
console.log(`\nFollow-ups (left alone on purpose, do these by hand or with a gated step):`);
for (const [key, files] of followUps) console.log(`  - ${key}  [${files.size} file(s), e.g. ${[...files].slice(0, 2).join(", ")}]`);
console.log(`  - Pictures that may show the old name (check by eye): ${imageHints.slice(0, 8).join(", ")}${imageHints.length > 8 ? ", ..." : ""}`);
console.log(`  - Netlify environment values VITE_COMPANY_NAME / VITE_PRODUCT_NAME / VITE_APP_NAME / VITE_SUPPORT_EMAIL, if they are set there (they override the code defaults).`);
console.log(`  - Code names (CSS classes nxq-*, database names nxq_*, NXQ_* secrets, X-NXQ-* headers, confirmation phrases) stay as they are: customers never see them.`);

// The database side: one tiny migration (gated: dry run, owner phrase, Approve). Draft 38 must be applied first; until then its draft file is renamed with the code above.
console.log(`\nDatabase rename (ONE new migration, a gated step; needs draft 38 "company name in one place" applied first):\n${renameDaySql(from, to).split("\n").map((l) => `    ${l}`).join("\n")}`);

if (apply) {
  const history = Array.isArray(brand.history) ? brand.history : [];
  history.push({ from, to, renamedAt: new Date().toISOString().slice(0, 10) });
  fs.writeFileSync(brandFile, `${JSON.stringify({ ...brand, company: to.company, product: to.product, familyPrefix: to.familyPrefix, history }, null, 2)}\n`);
  console.log(`\nbrand.json now says "${to.company}". Next: npm run test:ci-parity, then read docs/BRAND_RENAME_RUNBOOK.md.`);
} else {
  console.log(`\nNothing was changed. Add --apply to do it.`);
}
