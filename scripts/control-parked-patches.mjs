// CONTROL RUN for the patch 16 checks in scripts/test-parked-patches.mjs (2026-12-03): breaks ONE rule in a throwaway copy and demands the test goes red. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const patch = "src/components/OwnerRedesignRequests.tsx";
const copy = ["scripts/test-parked-patches.mjs", "docs/drafts/patches/README.md"];
const mutants = [
  ["the card reads a table directly", "  const [items, setItems]", '  const direct = supabase!.from("website_change_requests").select("*");\n  const [items, setItems]'],
  ["the card renders raw HTML", "              <p>{item.title}</p>", "              <p dangerouslySetInnerHTML={{ __html: item.title }} />"],
  ["the confirm before a rebuild is removed", "    if (!window.confirm(", "    if (false && !window.confirm("],
  ["the button stays on when a build is already running", "|| item.build_running} onClick", "} onClick"],
  ["the card calls a provider function", "    const result = await supabase.rpc(\"owner_list_blocked_redesign_requests\");", "    await fetch(\"https://example.invalid\");\n    const result = await supabase.rpc(\"owner_list_blocked_redesign_requests\");"],
];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-pp-control-"));
function stage(dir) {
  for (const f of copy) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  fs.cpSync("src", path.join(dir, "src"), { recursive: true });
  fs.cpSync("supabase/migrations", path.join(dir, "supabase/migrations"), { recursive: true });
  // The test also reads every parked patch and the draft it waits for (added when patch 27 was parked), so the copy needs both folders.
  fs.cpSync("docs/drafts/migrations", path.join(dir, "docs/drafts/migrations"), { recursive: true });
  fs.cpSync("docs/drafts/patches", path.join(dir, "docs/drafts/patches"), { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: dir });
}
const run = (dir) => spawnSync("node", ["scripts/test-parked-patches.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });
let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const patch16 = (base.stdout.match(/^FAIL.*patch 16.*$/gm) || []);
  const ok = !patch16.length;
  console.log(`${ok ? "PASS" : "FAIL"}  untouched copy keeps every patch 16 check green`);
  if (!ok) { bad += 1; console.log(patch16.slice(0, 4).join("\n")); }
  mutants.forEach(([name, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, patch); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length < 2) { bad += 1; console.log(`FAIL  mutant "${name}": text to break not found (control is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const r = run(dir); const caught = /^FAIL.*patch 16/m.test(r.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
