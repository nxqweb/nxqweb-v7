// The tier matrix: what each product and tier unlocks, read from the pinned copy of the database table (scripts/sql/local-full-schema/tier-matrix.json,
// kept true by the full-schema harness), with WHERE each rule is enforced in code. Used by scripts/tier-matrix.mjs (writes docs/TIER_MATRIX.md) and
// scripts/test-tier-matrix.mjs (CI: the doc is current and the code agrees with the table). No network, no database.
import fs from "node:fs";
import path from "node:path";

export const TIERS = ["starter", "growth", "intelligence", "enterprise"];
const TIER_NAMES = { starter: "Starter", growth: "Growth", intelligence: "Intelligence", enterprise: "Enterprise" };

// Plain words for every feature key. A key missing here shows as itself, and the test fails so a new key always gets words.
export const LABELS = {
  managed_website: "Managed website (built, hosted and looked after)",
  client_portal: "Client portal",
  hosting_monitoring: "Hosting and monitoring",
  ssl_security: "SSL and security basics",
  backups_recovery: "Backups and recovery",
  lead_capture: "Contact form and lead capture",
  lead_inbox: "Lead inbox in the portal",
  basic_analytics: "Basic visit counts",
  basic_seo: "Basic search setup",
  structured_data: "Search markup (structured data)",
  uptime_monitoring: "Uptime checks",
  technical_maintenance: "Technical maintenance",
  performance_monitoring: "Speed checks",
  accessibility_checks: "Accessibility checks",
  monthly_health_report: "Monthly health report",
  review_sections: "Customer reviews section",
  basic_optimization: "Basic improvements",
  change_requests: "Change requests",
  event_conversion_tracking: "Click, scroll and form tracking",
  advanced_analytics: "Page, click and scroll summaries",
  lead_source_attribution: "Where leads come from",
  service_area_seo: "Service-area search setup",
  seo_health_monitoring: "Search health checks",
  reputation_monitoring: "Reputation checks",
  content_optimization: "Content improvements",
  growth_reporting: "Growth reporting",
  lead_scoring_basic: "Basic lead scoring",
  competitor_opportunities: "Competitor opportunities",
  advanced_seo: "Advanced search setup",
  mouse_tracking: "Consent-based pointer tracking",
  behavior_heatmaps: "Screen attention map (heat points)",
  rage_dead_click_detection: "Frustrated-click detection",
  funnel_analysis: "Funnel analysis",
  ai_optimization: "AI improvement suggestions",
  ab_testing: "A/B testing",
  lead_scoring_advanced: "Advanced lead scoring",
  seo_intelligence: "Search intelligence",
  anomaly_detection: "Unusual-change alerts",
  conversion_optimization: "Conversion improvements",
  landing_page_experiments: "Landing page experiments",
  location_management: "Business locations",
  multi_location: "Multi-location (more than one location)",
  multi_site: "More than one website",
  custom_integrations: "Custom integrations",
  crm_sync: "CRM sync",
  custom_portals: "Custom portals",
  role_permissions: "Team roles and permissions",
  custom_workflows: "Custom workflows",
  advanced_reporting: "Advanced reporting",
  predictive_analytics: "Predictive analytics",
  custom_ai_agents: "Custom AI agents",
  priority_support: "Priority support",
  commerce_storefront: "Online store (storefront)",
};
const LIMIT_WORDS = {
  core_pages: (v) => (v === "custom" ? "custom pages" : `${v} pages`),
  max_locations: (v) => `${v} location${v === 1 ? "" : "s"}`,
  max_sites: (v) => (v === "custom" ? "custom sites" : `${v} sites`),
  retention_days: (v) => `kept ${v} days`,
  consent_required: (v) => (v ? "visitor consent" : ""),
  provider_gated: (v) => (v ? "needs a provider" : ""),
  owner_review_required: (v) => (v ? "owner review" : ""),
  production_change_requires_guard: (v) => (v ? "guarded" : ""),
  sensitive_field_capture: () => "",
  scroll_milestones: () => "", cta_clicks: () => "", form_funnel: () => "",
};

export function readPinned(root = process.cwd()) {
  return JSON.parse(fs.readFileSync(path.join(root, "scripts/sql/local-full-schema/tier-matrix.json"), "utf8")).rows;
}

const walk = (dir, test) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), test) : test(e.name) ? [path.join(dir, e.name)] : [])) : []);

// Where a feature key is CHECKED (not where it is seeded): screens and functions that ask the database, and database functions that check it.
export function findEnforcement(root = process.cwd()) {
  const found = new Map();
  const add = (key, where) => { if (!found.has(key)) found.set(key, new Set()); found.get(key).add(where); };
  const code = [...walk(path.join(root, "src"), (n) => /\.tsx?$/.test(n)), ...walk(path.join(root, "supabase/functions"), (n) => /\.(ts|mjs)$/.test(n))];
  for (const file of code) {
    const text = fs.readFileSync(file, "utf8");
    const rel = path.relative(root, file);
    const where = rel.startsWith("src/") ? `screen ${path.basename(rel).replace(/\.tsx?$/, "")}` : `function ${rel.split(path.sep)[2]}`;
    for (const m of text.matchAll(/target_feature_key\s*:\s*["']([a-z_]+)["']/g)) add(m[1], where);
  }
  for (const file of walk(path.join(root, "supabase/migrations"), (n) => n.endsWith(".sql"))) {
    const text = fs.readFileSync(file, "utf8");
    const num = path.basename(file).split("_")[0];
    for (const m of text.matchAll(/feature_access\((?:[\w.]+\s*,\s*)?'([a-z_]+)'/g)) add(m[1], `database ${num}`);
    for (const m of text.matchAll(/nxq_authorize_paid_capability\([^,()]+,\s*'([a-z_]+)'/g)) add(m[1], `database ${num}`);
  }
  return found;
}

// The website builder decides some tracking by tier NAME. Those lists must agree with the table.
export function builderTierLists(root = process.cwd()) {
  const text = fs.readFileSync(path.join(root, "supabase/functions/build-business-website/index.ts"), "utf8");
  const list = (name) => { const m = new RegExp(`const ${name} = (\\[[^\\]]*\\])\\.includes\\(tierKey\\)`).exec(text); return m ? JSON.parse(m[1]) : null; };
  return { advanced_analytics: list("advancedAnalytics"), mouse_tracking: list("mouseTracking") };
}

// "Everything in <lower plan>": a feature a lower tier has must be on every higher tier of the same product. Returns the breaks.
export function ladderBreaks(rows) {
  const breaks = [];
  for (const family of new Set(rows.map((r) => r.family))) {
    const fr = rows.filter((r) => r.family === family);
    for (const feature of new Set(fr.map((r) => r.feature))) {
      const on = TIERS.map((t) => fr.some((r) => r.tier === t && r.feature === feature && r.enabled));
      const first = on.indexOf(true);
      if (first < 0) continue;
      TIERS.forEach((t, i) => { if (i > first && !on[i]) breaks.push(`${family}/${feature}: ${TIER_NAMES[TIERS[first]]} has it, ${TIER_NAMES[t]} does not`); });
    }
  }
  return breaks;
}

// Features only some tiers have, that nothing in code checks (so nothing refuses a lower plan yet).
export function uncheckedTierFeatures(rows, enforcement) {
  const fr = rows.filter((r) => r.family === "business");
  return [...new Set(fr.map((r) => r.feature))].filter((k) => !enforcement.has(k) && !TIERS.every((t) => fr.some((r) => r.tier === t && r.feature === k && r.enabled)));
}

const limitText = (limits) => Object.entries(limits || {}).map(([k, v]) => (LIMIT_WORDS[k] ? LIMIT_WORDS[k](v) : `${k} ${v}`)).filter(Boolean).join(", ");

export function buildTierMatrixDoc({ rows, enforcement, catalog }) {
  const families = [...new Set(rows.map((r) => r.family))];
  const out = [];
  out.push("# Tier matrix: what each product and plan unlocks");
  out.push("");
  out.push("GENERATED by `node scripts/tier-matrix.mjs --write` from `scripts/sql/local-full-schema/tier-matrix.json` (the database table after every migration, pinned by the full-schema test). Do not edit by hand. `scripts/test-tier-matrix.mjs` fails in CI when this file is stale or the code disagrees with the table.");
  out.push("");
  out.push("How to read it: **yes** means the plan has the feature in the database. **Checked by** lists the places that actually refuse a client without it; a feature with nothing there is a description (it is either on for everyone or not built yet), not a lock. The plans page wording is separate (section 3) and must never promise more than this table.");
  out.push("");
  out.push("## 1. Products");
  out.push("");
  out.push("| Product | Shown on the site as | Tiers in the database | Per-client gate |");
  out.push("|---|---|---|---|");
  for (const f of catalog.families) {
    const n = rows.filter((r) => r.family === f.slug).length;
    const gate = f.slug === "booking" ? "migration 312: only clients the owner gives Booking" : f.slug === "business" || f.slug === "commerce" ? "the client's main plan" : "none yet";
    out.push(`| ${f.name} | ${f.eyebrow} (${f.status}) | ${n ? `${n} rows` : "none"} | ${gate} |`);
  }
  out.push("");
  for (const family of families) {
    const fr = rows.filter((r) => r.family === family);
    const keys = [...new Set(fr.map((r) => r.feature))];
    const firstTier = (k) => { const i = TIERS.findIndex((t) => fr.some((r) => r.tier === t && r.feature === k && r.enabled)); return i < 0 ? 99 : i; };
    keys.sort((a, b) => firstTier(a) - firstTier(b) || (LABELS[a] || a).localeCompare(LABELS[b] || b));
    out.push(`## 2${family === "business" ? "" : "b"}. ${family === "business" ? "Business website plans" : `${family[0].toUpperCase()}${family.slice(1)} plans`}`);
    out.push("");
    out.push(`| Feature | ${TIERS.map((t) => TIER_NAMES[t]).join(" | ")} | Checked by |`);
    out.push(`|---|${TIERS.map(() => "---").join("|")}|---|`);
    for (const k of keys) {
      const cells = TIERS.map((t) => { const r = fr.find((x) => x.tier === t && x.feature === k); if (!r) return "·"; if (!r.enabled) return "no"; const l = limitText(r.limits); return l ? `yes (${l})` : "yes"; });
      const where = [...(enforcement.get(k) || [])].sort();
      out.push(`| ${LABELS[k] || k} \`${k}\` | ${cells.join(" | ")} | ${where.length ? where.join(", ") : "nothing (description only)"} |`);
    }
    out.push("");
  }
  out.push("## 3. What the plans page promises (src/lib/productCatalog.ts)");
  out.push("");
  for (const t of catalog.tiers) {
    out.push(`- **${t.name}:** ${t.features.join("; ")}.`);
  }
  out.push("");
  out.push("## 4. Gaps this table shows (keep this list honest)");
  out.push("");
  const breaks = ladderBreaks(rows);
  out.push(breaks.length
    ? `- **"Everything in the plan below" breaks (${breaks.length}):** ${breaks.join("; ")}. The day a feature is built with the usual deny-by-default check, the higher plan would be refused. The fix is a small migration that adds the missing rows (as migration 313 did for the first four).`
    : `- **"Everything in the plan below" holds:** every higher Business plan has every feature of the plan below it (migration 313 added the four rows that were missing). \`scripts/test-tier-matrix.mjs\` fails if a new break appears.`);
  const unchecked = uncheckedTierFeatures(rows, enforcement);
  out.push(`- **Higher-plan features that nothing checks yet (${unchecked.length}):** ${unchecked.map((k) => LABELS[k] || k).join(", ") || "none"}. A lower plan does not have them in the table, but nothing refuses it either; harmless today only because none of them has a screen or a worker yet. Each needs its check the day it is built (\`current_client_feature_access\` in the screen, \`nxq_authorize_paid_capability\` in the worker).`);
  const pages = rows.filter((r) => r.family === "business" && r.feature === "managed_website").map((r) => `${TIER_NAMES[r.tier]} ${r.limits?.core_pages ?? "?"}`).join(", ");
  out.push(`- **Page counts in the table (${pages})** are not read by the builder; the plans page promises "Premium one-page website" for Starter. The table is the over-promise (audit B2); nothing shows it to clients.`);
  out.push("- **Booking, Members, Menu and the receptionist** have no tier rows: they are gated by switches and, for Booking, by migration 312. Their prices are not in the database.");
  out.push("");
  return `${out.join("\n")}\n`;
}

export function readCatalog(root = process.cwd()) {
  // Read the catalog source as text (it is TypeScript); only names, eyebrows, statuses and tier feature lists are needed.
  const text = fs.readFileSync(path.join(root, "src/lib/productCatalog.ts"), "utf8");
  const familyBlock = text.slice(text.indexOf("export const productFamilyCatalog"), text.indexOf("export const productTiers"));
  const families = [...familyBlock.matchAll(/slug: "([a-z-]+)",\s*name: "([^"]+)",[\s\S]*?status: "([a-z]+)",[\s\S]*?eyebrow: "([^"]+)"/g)].map((m) => ({ slug: m[1], name: m[2], status: m[3], eyebrow: m[4] }));
  const tierBlock = text.slice(text.indexOf("export const productTiers"), text.indexOf("export function isPubliclySelectableFamily"));
  const tiers = [...tierBlock.matchAll(/key: "([a-z]+)",\s*name: "([^"]+)",[\s\S]*?features: \[([\s\S]*?)\],/g)].map((m) => ({ key: m[1], name: m[2], features: [...m[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]) }));
  return { families, tiers };
}
