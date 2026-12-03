// CONTROL RUN for scripts/test-multi-page-builder.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the helper, the static-SEO helper and the v2 template to a throwaway folder,
// breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const helper = "supabase/functions/_shared/multi-page.mjs";
const v2 = "templates/business-v2";
const builder = "supabase/functions/build-business-website/index.ts";
const patch = "docs/drafts/function-patches/build-business-website.multi-page.patch";
const copyFiles = ["scripts/test-multi-page-builder.mjs", helper, "supabase/functions/_shared/static-seo.mjs", builder, patch];
const mutants = [
  ["Starter's page cap grows from 3 to 4", helper, "starter: 3,", "starter: 4,"],
  ["About is kept and Services dropped first (wrong drop order)", helper, 'DROP_ORDER = Object.freeze(["about", "services"])', 'DROP_ORDER = Object.freeze(["services", "about"])'],
  ["Contact is no longer always on", helper, 'ALWAYS_ON = Object.freeze(["home", "contact"])', 'ALWAYS_ON = Object.freeze(["home"])'],
  ["any website_template value starting a v2 build, not just the exact one", helper, "plan.website_template === TEMPLATES.v2 ?", "plan.website_template !== TEMPLATES.v1 ?"],
  ["an unknown tier gets the biggest page set instead of the Starter set", helper, "return Object.hasOwn(TIER_PAGE_CAPS, key) ? TIER_PAGE_CAPS[key] : TIER_PAGE_CAPS.starter;", "return Object.hasOwn(TIER_PAGE_CAPS, key) ? TIER_PAGE_CAPS[key] : TIER_PAGE_CAPS.enterprise;"],
  ["a page id that is not one of the four is accepted from config (both layers of the check removed)", helper, `Object.hasOwn(PAGE_FILES, entry.id) && entry.enabled === true) on.add(entry.id); });\n  return Object.keys(PAGE_FILES).filter((id) => on.has(id));`, `entry.enabled === true) on.add(entry.id); });\n  return [...on];`],
  ["the page title puts the business first", helper, "`${PAGE_LABELS[id]} | ${name}`", "`${name} | ${PAGE_LABELS[id]}`"],
  ["a page's own title is no longer cut to 70 characters", helper, "flat(entry?.title).slice(0, 70)", "flat(entry?.title)"],
  ["inner pages report the hero parts they never have as skipped", helper, 'const skipped = id === "home" ? result.skipped : result.skipped.filter((item) => !HERO_ONLY.has(item.part));', "const skipped = result.skipped;"],
  ["links to pages that are off are never removed", helper, "if (matches.length === 1) {", "if (matches.length === 99) {"],
  ["the home 'View Services' button snippet no longer matches the template", helper, `id="secondary-cta" href="./services.html">View Services</a>`, `id="secondary-cta" href="./services.html">View services</a>`],
  ["the sitemap lists pages that are off", helper, "const urls = Object.keys(PAGE_FILES).filter((id) => on.has(id))", "const urls = Object.keys(PAGE_FILES).filter(() => true)"],
  ["the sitemap accepts a plain http address", helper, String.raw`/^https:\/\/[a-z0-9]`, String.raw`/^https?:\/\/[a-z0-9]`],
  ["the base64 wrapper forgets the menu cleanup", helper, "const links = stripDisabledLinks(seo.html, ids, id);", "const links = { html: seo.html, removed: [], skipped: [] };"],
  ["the base64 wrapper mangles non-English text", helper, "const bytes = new TextEncoder().encode(text);", "const bytes = Uint8Array.from(text, (ch) => ch.charCodeAt(0) & 255);"],
  ["the patch reads a new secret", patch, "+  const buildPlanRecord = ", "+  const leak = Deno.env.get(\"SOMETHING_SECRET\");\n+  const buildPlanRecord = "],
  ["the patch lets any template folder be fetched", patch, "Unknown website template.", "Unknown template."],
  ["the patch no longer keeps v1 as the default", patch, "template: string = TEMPLATES.v1", "template: string = TEMPLATES.v2"],
  ["the patch drops the home page's report shape the proof step reads", patch, 'if (pageId === "home") staticSeoReport', 'if (pageId === "none") staticSeoReport'],
  ["the patch skips the static options on the pages", patch, "applyPageToBase64(applyStaticOptionsToBase64(fetched, pageOptions), staticFacts, pageId, pageIds)", "applyPageToBase64(fetched, staticFacts, pageId, pageIds)"],
  ["the builder changes next to the patch so it no longer applies", builder, "import { getBusinessIndustryPreset, getPresetServiceDescription }", "import { getPresetServiceDescription, getBusinessIndustryPreset }"],
  ["the template renames its About file but the builder still copies the old name", `${v2}/app.js`, "about: './about.html'", "about: './about-us.html'"],
  ["the template changes the menu text and the builder's link cleanup no longer finds it", `${v2}/index.html`, `data-page="about">About</a>`, `data-page="about">About us</a>`],
  ["a page the builder would copy is missing from the template", "DELETE", `${v2}/services.html`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-mp-control-"));
function stage(dir) {
  fs.cpSync(v2, path.join(dir, v2), { recursive: true });
  for (const f of copyFiles) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
}
const run = (dir) => spawnSync("node", ["scripts/test-multi-page-builder.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const baseOk = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${baseOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baseOk) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    if (file === "DELETE") fs.rmSync(path.join(dir, from));
    else {
      const target = path.join(dir, file);
      const text = fs.readFileSync(target, "utf8");
      if (text.split(from).length < 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found (the control run is stale)`); return; }
      fs.writeFileSync(target, text.replace(from, () => to));
    }
    const result = run(dir);
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
