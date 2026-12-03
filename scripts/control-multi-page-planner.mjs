// CONTROL RUN for scripts/test-multi-page-planner.mjs (2026-12-04): breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const helper = "supabase/functions/_shared/multi-page.mjs";
const patch = "docs/drafts/function-patches/prepare-build-plan.multi-page.patch";
const planner = "supabase/functions/prepare-build-plan/index.ts";
const copyFiles = ["scripts/test-multi-page-planner.mjs", helper, "supabase/functions/_shared/page-plan.mjs", "supabase/functions/_shared/static-seo.mjs", patch, planner];
const mutants = [
  ["Starter's cap grows to 4", helper, "starter: 3,", "starter: 4,"],
  ["Contact is no longer always on", helper, 'ALWAYS_ON = Object.freeze(["home", "contact"])', 'ALWAYS_ON = Object.freeze(["home"])'],
  ["an unknown tier gets the biggest set", helper, "TIER_PAGE_CAPS.starter;", "TIER_PAGE_CAPS.enterprise;"],
  ["a page label is renamed so the builder no longer understands it", helper, 'services: "Services", about', 'services: "Our Services", about'],
  ["Growth's cap shrinks to 3 so it loses About", helper, "growth: 5,", "growth: 3,"],
  ["the patch reads a secret", patch, "+import { PAGE_LABELS", '+const leak = Deno.env.get("X_SECRET");\n+import { PAGE_LABELS'],
  ["the patch marks plans v2 twice", patch, "+        website_template: TEMPLATES.v2,", "+        website_template: TEMPLATES.v2, website_template: TEMPLATES.v2,"],
  ["the patch stops cutting the page list", patch, "choosePages(pages, tierKey).map", "pages.map"],
  ["the patch removes the planner's own plan-limit cut", patch, " pages = limitPages(pages, pageLimit);", "-      pages = limitPages(pages, pageLimit);"],
  ["the planner changes next to the patch so it no longer applies", planner, 'import { limitPages, suggestedPages } from "../_shared/page-plan.mjs";', 'import { suggestedPages, limitPages } from "../_shared/page-plan.mjs";'],
];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-mpp-control-"));
function stage(dir) { for (const f of copyFiles) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); } spawnSync("git", ["init", "-q"], { cwd: dir }); }
const run = (dir) => spawnSync("node", ["scripts/test-multi-page-planner.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });
let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const ok = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${ok ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!ok) { bad += 1; console.log(base.stdout.split("\n").filter((l) => /^FAIL/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length < 2) { bad += 1; console.log(`FAIL  mutant "${name}": text to break not found (control is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const r = run(dir); const caught = r.status !== 0 && /^FAIL/m.test(r.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
