// Brand rename core (pure functions + a read-only repo scan). Used by scripts/rename-brand.mjs and tested by scripts/test-rename-brand.mjs.
//
// What it renames: the CUSTOMER-FACING brand only, i.e. the current company word (for example "NXQX") and the names built from it
// ("NXQX-Web", "NXQX-Business", "NXQX-Commerce", ...), in the app, the client-site templates, the example sites, the Edge functions and the tests that check that text.
// What it NEVER renames (on purpose, because changing them breaks stored data, live infrastructure or gated settings):
//   - lowercase code names: CSS classes and variables (nxq-page, --nxq-gold, data-nxq-theme), database names (nxq_*), ids, storage keys;
//   - environment and secret names (NXQ_*), request headers (X-NXQ-*), the workflow confirmation phrases (APPLY-NXQ-..., CONFIGURE-NXQ-...);
//   - markers saved inside client records ("NXQ WEB WEBSITE SETUP REPORT", "NXQ MORE INFO REQUEST", ...), which old records still contain;
//   - e-mail addresses and host names (a mailbox or a Netlify site is renamed outside the code first);
//   - applied migrations (history is never rewritten; stored names need a NEW migration) and workflow files (a gated change).
// The scan reports every one of those so nothing is forgotten.

export const TEXT_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".json", ".html", ".css", ".svg", ".txt", ".xml", ".webmanifest", ".md", ".toml", ".patch"]);

// Folders the rename edits. docs/drafts holds parked CODE (draft functions, patches that must keep applying), so it is renamed with the code.
// The rest of docs/ is opt-in (it is internal history and notes), except GENERATED docs: docs/TIER_MATRIX.md quotes the plans page and family
// names, and CI checks it equals what scripts/tier-matrix.mjs writes, so it is renamed with the code that generates it (rehearsal 2026-12-15).
export const GENERATED_DOCS = ["docs/TIER_MATRIX.md"];
export const RENAME_ROOTS = ["src", "templates", "public", "supabase/functions", "scripts", "docs/drafts", ...GENERATED_DOCS, "index.html", "README.md"];
export const DOCS_ROOT = "docs";

// Never edited by the rename. Reported instead.
export const SKIP_PREFIXES = [
  "supabase/migrations/", // applied history: stored names need a new migration
  ".github/", // gated: workflow changes need the owner's approval
  "scripts/sql/", // SQL tests read the database text written by migrations
  "node_modules/", "dist/", ".git/",
  "brand.json", // written by the rename itself
  "scripts/lib/brand-rename.mjs", "scripts/rename-brand.mjs", "scripts/test-rename-brand.mjs", "scripts/rehearse-rename-brand.mjs",
];

// Literal text that contains the old word but must stay exactly as it is.
export const PROTECTED_LITERALS = [
  "NXQ WEB WEBSITE SETUP REPORT",
  "NXQ TARGETED MORE INFO REQUEST",
  "NXQ MORE INFO REQUEST",
  "APPLY-NXQ-SUPABASE-STAGING",
  "CONFIGURE-NXQ-STAGING-RUNTIME",
];

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function validateNames({ company, product, familyPrefix }) {
  const problems = [];
  for (const [label, value] of Object.entries({ company, product, familyPrefix })) {
    if (typeof value !== "string" || !value.trim()) problems.push(`${label} is empty`);
    else if (value !== value.trim()) problems.push(`${label} has spaces at the start or end`);
    else if (/[<>"'`\\{}$%]/.test(value)) problems.push(`${label} has a character that breaks code, HTML or SQL messages (< > " ' \` \\ { } $ %)`);
    else if (value.length > 40) problems.push(`${label} is longer than 40 characters`);
  }
  return problems;
}

// Pure text rename. from/to: { company, product, familyPrefix }. Returns { text, count }.
export function renameBrandText(input, from, to) {
  if (typeof input !== "string") return { text: input, count: 0 };
  let text = input;
  let count = 0;
  // 1. Park the protected literals behind placeholders that cannot match any rule.
  const parked = [];
  for (const literal of PROTECTED_LITERALS) {
    text = text.split(literal).join(`\u0000P${parked.length}\u0000`);
    parked.push(literal);
  }
  // Not glued to a letter, digit or underscore before it. A "\n" or "\t" escape right before the name still counts as a boundary (text like "...\nNXQX-Web" in a string).
  const before = String.raw`(?<!(?<!\\)[A-Za-z0-9_])`;
  const apply = (pattern, replacement) => {
    text = text.replace(pattern, () => { count += 1; return replacement; });
  };
  // 2. The product name first ("NXQX-Web" -> "<new product>"), then family names ("NXQX-Business" -> "<prefix>-Business"),
  //    then the bare company word. Only the exact current casing is touched; lowercase code names (nxq-page, nxq_*) never match.
  if (from.product) apply(new RegExp(`${before}${escapeRegExp(from.product)}(?![A-Za-z0-9_])`, "g"), to.product);
  if (from.familyPrefix) apply(new RegExp(`${before}(?<!-)${escapeRegExp(from.familyPrefix)}-(?=[A-Z])`, "g"), `${to.familyPrefix}-`);
  // "<company>-managed" style words (dash, then a lowercase word) are customer text too; a dash before a capital is a family name (rule above), a bare dash is left alone.
  if (from.company) apply(new RegExp(`${before}(?<!-)${escapeRegExp(from.company)}(?![A-Za-z0-9_]|-(?![a-z]))`, "g"), to.company);
  // 3. The lowercase form used in a label lookup ("nxqx recommends" in supabase/functions/_shared/site-options.mjs) follows the company word.
  if (from.company) apply(new RegExp(`(?<![A-Za-z0-9_.@/-])${escapeRegExp(from.company.toLowerCase())}(?= recommends)`, "g"), to.company.toLowerCase());
  // 4. Put the protected literals back.
  text = text.replace(/\u0000P(\d+)\u0000/g, (_, i) => parked[Number(i)]);
  return { text, count };
}

// Things the rename leaves alone, found in a piece of text, for the follow-up report.
export function findFollowUps(input, from, { customerFacing = true } = {}) {
  const found = [];
  let text = String(input ?? "");
  for (const literal of PROTECTED_LITERALS) text = text.split(literal).join(" ");
  const add = (kind, value) => found.push({ kind, value });
  for (const m of text.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) if (/nxq/i.test(m[0])) add("email address", m[0]);
  for (const m of text.matchAll(/\b[a-z0-9-]*nxq[a-z0-9-]*\.(?:netlify\.app|com|net|io|dev|app|co)\b/gi)) add("host name", m[0]);
  if (customerFacing) for (const m of text.matchAll(/(?<![A-Za-z0-9_-])NXQ(?![A-Za-z0-9_-])/g)) add("the older word NXQ in customer-facing text", m[0]);
  if (from.company) for (const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(from.company)}(?![A-Za-z0-9_-])`, "g"))) add(`the company word ${from.company}`, m[0]);
  return found;
}

// Rename day in the DATABASE (after draft 38 / its real migration is applied): customer-facing database messages read the name from
// public.brand_company_name() and public.brand_product_name(), so the rename is these two tiny functions plus the stored display names.
// Returns the SQL for ONE new migration. Names are already checked by validateNames (no quotes, no %), so they are safe inside '...'.
export function renameDaySql(from, to) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const oldPrefix = `${from.familyPrefix}-`;
  return [
    `-- Company rename in the database: "${from.company}" -> "${to.company}" (printed by scripts/rename-brand.mjs).`,
    `-- Needs draft 38 (company name in one place) applied first. Messages already stored in rows stay as written (history).`,
    `create or replace function public.brand_company_name() returns text language sql stable set search_path = '' as $brand$ select ${q(to.company)}::text $brand$;`,
    `create or replace function public.brand_product_name() returns text language sql stable set search_path = '' as $brand$ select ${q(to.product)}::text $brand$;`,
    `update public.product_families set name = ${q(`${to.familyPrefix}-`)} || substr(name, ${oldPrefix.length + 1}) where left(name, ${oldPrefix.length}) = ${q(oldPrefix)};`,
    `update public.nxq_products set product_name = case when product_name = ${q(from.product)} then ${q(to.product)} else ${q(`${to.familyPrefix}-`)} || substr(product_name, ${oldPrefix.length + 1}) end where product_name = ${q(from.product)} or left(product_name, ${oldPrefix.length}) = ${q(oldPrefix)};`,
    `update public.nxq_sales_outreach_settings set sender_display_name = replace(sender_display_name, ${q(from.product)}, ${q(to.product)}), sender_business_name = replace(sender_business_name, ${q(from.product)}, ${q(to.product)}), updated_at = now() where singleton = true;`,
  ].join("\n");
}
