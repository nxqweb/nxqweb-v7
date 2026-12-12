// CONTROL RUN for scripts/test-ai-grounding-superlatives.mjs (2026-12-04): breaks ONE rule in a throwaway copy and demands the test goes red. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const file = "supabase/functions/_shared/ai-grounding.mjs";
const speedClaim = "/\\b(?:fast|fastest|quickest|swiftest|speediest|rapid|timely|prompt|responsive)\\b/i";
const mutants = [
  ["'fastest' is no longer flagged (the original gap)", `["speed or responsiveness claim", ${speedClaim}, ${speedClaim}]`, `["speed or responsiveness claim", /\\b(?:fast|rapid|timely|prompt|responsive)\\b/i, /\\b(?:fast|rapid|timely|prompt|responsive)\\b/i]`],
  ["'finest', 'number one' and the other leadership words are no longer flagged", "|finest|greatest|number[- ]one|no\\.\\s?1|unmatched|unbeatable|unrivall?ed|second to none|best[- ]in[- ]class|world[- ]class|top[- ]notch)\\b/i, /\\b(?:best|leading|leader|premier|finest", ")\\b/i, /\\b(?:best|leading|leader|premier|finest"],
  ["the price rule is removed", `  ["price claim", /\\b(?:cheapest|lowest[- ]prices?|lowest[- ]rates?)\\b/i, /\\b(?:cheapest|lowest[- ]prices?|lowest[- ]rates?)\\b/i],\n`, ""],
  ["the speed rule starts flagging the harmless word 'quickly'", `"speed or responsiveness claim", /\\b(?:fast|fastest|quickest|swiftest|speediest|`, `"speed or responsiveness claim", /\\b(?:quickly|fast|fastest|quickest|swiftest|speediest|`],
  ["the speed rule starts flagging the harmless comparative 'faster'", `"speed or responsiveness claim", /\\b(?:fast|fastest|quickest|swiftest|speediest|`, `"speed or responsiveness claim", /\\b(?:faster|fast|fastest|quickest|swiftest|speediest|`],
  ["a client's own wording no longer allows the claim (support pattern never matches)", `["price claim", /\\b(?:cheapest|lowest[- ]prices?|lowest[- ]rates?)\\b/i, /\\b(?:cheapest|lowest[- ]prices?|lowest[- ]rates?)\\b/i]`, `["price claim", /\\b(?:cheapest|lowest[- ]prices?|lowest[- ]rates?)\\b/i, /(?!)/]`],
  ["two rules share one label", `["price claim",`, `["guarantee",`],
  ["the old 'best' rule is broken", `"market leadership claim", /\\b(?:best|leading`, `"market leadership claim", /\\b(?:leading`],
];
const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-groundctl-"));
function stage(dir) {
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.copyFileSync("scripts/test-ai-grounding-superlatives.mjs", path.join(dir, "scripts/test-ai-grounding-superlatives.mjs"));
  fs.cpSync("supabase/functions/_shared", path.join(dir, "supabase/functions/_shared"), { recursive: true });
}
const run = (dir) => spawnSync("node", ["scripts/test-ai-grounding-superlatives.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });
let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const ok = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${ok ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!ok) { bad += 1; console.log((base.stdout + base.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 4).join("\n")); }
  mutants.forEach(([name, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": text to break not found exactly once (control is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const r = run(dir); const caught = r.status !== 0 && /^FAIL/m.test(r.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
