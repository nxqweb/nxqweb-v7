// CONTROL RUN for the trade-preset checks in scripts/test-business-default-copy.mjs (2026-12-03): breaks ONE rule in a throwaway copy and demands the test goes red. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const presets = "supabase/functions/_shared/business-industry-presets.ts";
const mutants = [
  ["a plumbing trust point claims a licence", `"Easy service requests", "Mobile-first contact options", "Clear service-area guidance", config.urgentPoint`, `"Licensed and insured plumbers", "Mobile-first contact options", "Clear service-area guidance", config.urgentPoint`],
  ["an HVAC headline promises speed", "`${businessName}. Clear ${config.topic} help. Clear next steps.`", "`${businessName}. The fastest ${config.topic} help in town.`"],
  ["a service description claims a guarantee", `"Requests for slow or blocked drains, with space for where the problem is and what has already been tried."`, `"We guarantee every blocked drain is fixed the same day, with 20 years of experience."`],
  ["a service description is too short to be useful", `"furnace": "Furnace repair and replacement inquiries, organized around the type of furnace and what the property needs."`, `"furnace": "Furnaces."`],
  ["a preset leaks the Terium name into client copy", `heroSubheadline: config.subheadline,`, `heroSubheadline: config.subheadline + " Built by Terium.",`],
  ["tree care no longer wins over landscaping", `  if (/\\b(tree|arbor|forestry)\\b/.test(normalized)) return treeServicesPreset;\n  if (/\\b(roof`, `  if (/\\b(roof`],
  ["a dental practice now gets a trade preset", `  if (/\\b(clean|cleaner|cleaners|cleaning|janitorial|maid)\\b/.test(normalized)) return cleaningPreset;`, `  if (/\\b(clean|cleaner|cleaners|cleaning|janitorial|maid|dental)\\b/.test(normalized)) return cleaningPreset;`],
  ["the roofing preset reuses the plumbing key", `key: "roofing_services_v1"`, `key: "plumbing_services_v1"`],
  ["plumbing is no longer recognised", `if (/\\b(plumb|plumber|plumbers|plumbing)\\b/.test(normalized)) return plumbingPreset;`, `if (/\\b(plumberz)\\b/.test(normalized)) return plumbingPreset;`],
];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-preset-control-"));
function stage(dir) {
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.copyFileSync("scripts/test-business-default-copy.mjs", path.join(dir, "scripts/test-business-default-copy.mjs"));
  fs.cpSync("supabase/functions/_shared", path.join(dir, "supabase/functions/_shared"), { recursive: true });
  fs.mkdirSync(path.join(dir, "supabase/functions/build-business-website"), { recursive: true });
  fs.copyFileSync("supabase/functions/build-business-website/index.ts", path.join(dir, "supabase/functions/build-business-website/index.ts"));
}
const run = (dir) => spawnSync("node", ["scripts/test-business-default-copy.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });
let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const ok = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${ok ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!ok) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 4).join("\n")); }
  mutants.forEach(([name, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, presets); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": text to break not found exactly once (control is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const r = run(dir); const caught = r.status !== 0 && /^FAIL/m.test(r.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
