// CONTROL RUN for scripts/test-site-brand.mjs (2026-12-02). A test that cannot fail proves nothing, so this copies the brand helper, the parked builder patch and what the test
// reads to a throwaway folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
// For the patch, "red" must be a failing check about the RULE: a mutated patch is also a corrupt patch, and failing only the "applies cleanly" check does not count.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const helper = "supabase/functions/_shared/site-brand.mjs";
const patch = "docs/drafts/patches/15_builder_brand.patch";
const copy = [
  "scripts/test-site-brand.mjs", helper, "supabase/functions/_shared/site-photos.mjs", "supabase/functions/build-business-website/index.ts", patch,
  "templates/business-v1/app.js", "docs/drafts/migrations/15_site_brand.sql", "docs/BUSINESS_SITE_BRAND_PLAN.md",
];
// [name, file, exact text to find (must occur exactly once), text to put instead]
const mutants = [
  ["a picture from any storage bucket is accepted", helper, ` || row.bucket_id !== "client-files"`, ``],
  ["the 8 MB size limit is removed", helper, ` || Number(row.file_size) > MAX_BRAND_PUBLISH_BYTES`, ``],
  ["the safety-check fingerprint is no longer required", helper, `typeof row.content_sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.content_sha256.toLowerCase())`, `false`],
  ["a second logo is used as well (no longer one per role)", helper, `    if (selected[role]) { skipped.push({ file_id: row.file_id, reason: \`more than one \${role}\` }); continue; }\n`, ``],
  ["any background style text is accepted from the database", helper, ` && BACKGROUND_MODES.includes(raw.background_mode)`, ``],
  ["any file name is accepted as the logo", helper, `FILE_NAME.test(names.logo) && names.logo.startsWith("logo.")`, `true`],
  ["'my own picture' is used even when no picture was published", helper, `if (choices.backgroundMode === "image" && typeof names.background === "string" && FILE_NAME.test(names.background) && names.background.startsWith("background."))`, `if (choices.backgroundMode === "image")`],
  ["every brand file is treated as wanted (old pictures never removed)", helper, ` && !keep.has(name)`, ` && false`],
  ["the stale-file cleanup is allowed to touch other files in the folder", helper, `FILE_NAME.test(name) && !keep.has(name)`, `!keep.has(name)`],
  ["merging the logo wipes the rest of the brand settings", helper, `...(logo ? { brand: { ...(base.brand || {}), logo } } : {})`, `...(logo ? { brand: { logo } } : {})`],
  ["a real database error is mistaken for 'function missing'", helper, `return code === "PGRST202" ||`, `return code === "PGRST202" || code === "42883" ||`],
  ["the helper starts logging", helper, `export const BRAND_ROLES = Object.freeze(["logo", "background"]);`, `export const BRAND_ROLES = Object.freeze(["logo", "background"]);\nconsole.log("brand");`],
  ["the patch skips the pause and kill-switch check before a download", patch, `+    await assertProviderMutationAllowed(admin, job); // a paused client or a kill switch always stops the build; it is never swallowed below\n`, ``],
  ["the patch no longer checks the safety-check fingerprint", patch, `+    if (await sha256Hex(bytes) !== String(row.content_sha256).toLowerCase()) { notes.push({ file_id: row.file_id, reason: "the file changed after its safety check" }); continue; }\n`, ``],
  ["the patch swallows a temporary download problem (a live picture could be dropped)", patch, `+    if (download.error || !download.data) throw new Error("A website brand picture could not be downloaded, so the build will retry.");`, `+    if (download.error || !download.data) { notes.push({ file_id: row.file_id, reason: "could not download" }); continue; }`],
  ["the patch writes pictures into the gallery folder", patch, "+    await upsertRepoFile(owner, repo, branch, `brand/${name}`,", "+    await upsertRepoFile(owner, repo, branch, `gallery/${name}`,"],
  ["the patch no longer adds the brand fields to the quality-gate copy of the config", patch, `+  const generated = applyBrandConfig(buildSiteConfig(`, `+  const generated = (buildSiteConfig(`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-site-brand-control-"));
function stage(dir) { for (const rel of copy.filter((r) => fs.existsSync(r))) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); } fs.mkdirSync(path.join(dir, "supabase/migrations"), { recursive: true }); }
const run = (dir) => spawnSync("node", ["scripts/test-site-brand.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const baseOk = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${baseOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baseOk) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = run(dir);
    const fails = result.stdout.split("\n").filter((l) => l.startsWith("FAIL"));
    const aboutTheRule = file === patch ? fails.some((l) => !/applies cleanly/.test(l)) : fails.length > 0;
    const caught = result.status !== 0 && aboutTheRule;
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
