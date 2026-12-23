import fs from "node:fs";

const read = (path) => fs.readFileSync(path, "utf8");
const config = read("src/lib/appConfig.ts");
const home = read("src/pages/PublicHome.tsx");
const catalog = read("src/lib/productCatalog.ts");
const plans = read("src/pages/PublicPlans.tsx");
const html = read("index.html");
const template = read("templates/business-v1/index.html");
const migration = read("supabase/migrations/232_nxqx_brand_and_nxq_branch_names.sql");
const outreach = read("supabase/functions/draft-sales-outreach-ai/index.ts");
const infrastructure = read("supabase/functions/provision-project-infrastructure/index.ts");

const checks = [
  ["parent company defaults to Terium", config.includes('VITE_COMPANY_NAME || "Terium"')],
  ["website branch defaults to Terium Web", config.includes('VITE_PRODUCT_NAME || "Terium Web"')],
  ["support contact defaults to current NXQweb@ inbox (real mailbox; address unchanged)", config.includes('VITE_SUPPORT_EMAIL || "NXQweb@protonmail.com"')],
  ["public metadata identifies Terium Web by Terium", html.includes("Terium Web by Terium") && html.includes("Premium Managed Websites")],
  ["public header shows Terium with Web beneath it", home.includes("<strong>Terium</strong>") && home.includes("<span>Web</span>")],
  ["frontend product catalog uses NXQX-* names", ["Terium-Business","Terium-Booking","Terium-Commerce","Terium-Menu","Terium-Property","Terium-Multi-Location","Terium-Membership","Terium-Enterprise Systems"].every((name) => catalog.includes(name))],
  ["public plan cards use NXQX-* names", ["Terium-Business","Terium-Booking","Terium-Commerce","Terium-Menu","Terium-Property","Terium-Multi-Location","Terium-Membership","Terium-Enterprise"].every((name) => plans.includes(name))],
  ["generated Business template attributes Terium Web", template.includes("Website managed by Terium Web")],
  ["database catalog receives branch display names", migration.includes("when 'business' then 'NXQ-Business'") && migration.includes("when 'web' then 'NXQ-Web'")],
  ["stable identifiers remain unchanged", migration.includes("Stable database identifiers") && !migration.includes("update public.nxq_accounts")],
  ["approved and sent outreach cannot be rewritten", migration.includes("where status in ('draft','needs_review')")],
  ["AI outreach identifies Terium Web as an Terium branch", outreach.includes("Terium Web, a branch of Terium")],
  ["generated project descriptions use Terium Web", infrastructure.includes("website managed by Terium Web")],
  ["legacy setup evidence marker remains stable", read("src/pages/ClientPortal.tsx").includes("NXQ WEB WEBSITE SETUP REPORT")],
];

let failed = 0;
for (const [label, passed] of checks) {
  console.log(`${passed ? "PASS" : "FAIL"} ${label}`);
  if (!passed) failed += 1;
}
console.log(`\n${checks.length - failed}/${checks.length} Terium brand checks passed.`);
if (failed) process.exit(1);
