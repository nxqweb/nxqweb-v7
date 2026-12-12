// CONTROL RUN for scripts/manual/business-brand-e2e.mjs (2026-12-02). A test that cannot fail proves nothing, so this copies the template to a throwaway folder,
// breaks ONE rule at a time, runs the real-browser test against the broken copy, and demands it goes red for each. The untouched copy must stay green.
// Needs Playwright like the browser test: `PW_FROM=<global node_modules>/ node scripts/control-business-brand.mjs`. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const source = "templates/business-v1";
// [name, file, exact text to find (must occur exactly once), text to put instead]
const mutants = [
  ["any logo path is accepted (logo allowlist removed)", "app.js", " || !LOGO_SRC.test(logo.src)", ""],
  ["any background path is accepted (background allowlist removed)", "app.js", "typeof background.src === 'string' && BACKGROUND_SRC.test(background.src)", "typeof background.src === 'string'"],
  ["any background style name is accepted", "app.js", "BACKGROUND_STYLES.has(background.style) && ", ""],
  ["the 'ambient' default style draws a layer", "app.js", "background.style !== 'ambient'", "true"],
  ["the dim amount is not clamped", "app.js", "Math.min(0.85, Math.max(0, Number.isFinite(asked) && background.dim !== null && background.dim !== '' ? asked : DEFAULT_BACKGROUND_DIM))", "asked"],
  ["bright pictures are no longer dimmed enough (automatic dimming removed)", "app.js", "String(readableDim(probe, dim))", "String(dim)"],
  ["switching light and dark no longer re-fits the dimming", "app.js", "      document.addEventListener('nxq-mode-change', fit);\n", ""],
  ["the logo plate colour is inverted", "app.js", "const tone = opaque || light / solid / 255 < 0.5 ? 'light' : 'dark';", "const tone = opaque || light / solid / 255 < 0.5 ? 'dark' : 'light';"],
  ["the logo is shown before it has loaded (broken picture for a missing file)", "app.js", "  probe.src = logo.src;\n}", "  headerPlate.hidden = false;\n  heroPlate.hidden = false;\n  probe.src = logo.src;\n}"],
  ["showName off is ignored", "app.js", "    if (logo.showName === false) $('brand-name')?.classList.add('sr-only');\n", ""],
  ["the letter mark is 'N' for every client again", "app.js", "  text('brand-mark', mark);\n", "  text('brand-mark', 'N');\n"],
  ["the hero cards show the same filler for every client again", "app.js", "  renderHeroCards(services);\n", ""],
  ["the page body paints over the background (the bug the pixel check caught)", "styles.css", "html[data-bg] body { background: transparent; }\n", ""],
  ["the dimming overlay is removed", "styles.css", 'html[data-bg="image"] .site-bg::after { content: ""; position: absolute; inset: 0; background: var(--bg); opacity: var(--site-bg-dim, .6); }\n', ""],
  ["the hero cards float over each other again on phones", "styles.css", "  .visual-card { position: relative; inset: auto; width: min(360px, 86%); }\n", ""],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-brand-control-"));
const stage = (name) => { const dir = path.join(root, name); fs.cpSync(source, dir, { recursive: true }); return dir; };
const run = (dir) => spawnSync("node", ["scripts/manual/business-brand-e2e.mjs"], { encoding: "utf8", timeout: 240000, env: { ...process.env, TEMPLATE_DIR: dir } });

let bad = 0;
try {
  const clean = run(stage("clean"));
  const cleanOk = clean.status === 0 && !/^FAIL/m.test(clean.stdout);
  console.log(`${cleanOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!cleanOk) { bad += 1; console.log((clean.stdout + clean.stderr).split("\n").filter((l) => /^FAIL|Error/.test(l)).slice(0, 6).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = stage(`m${i}`); const target = path.join(dir, file); const text = fs.readFileSync(target, "utf8");
    if (text.split(from).length !== 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found exactly once (the control run is stale)`); return; }
    fs.writeFileSync(target, text.replace(from, () => to));
    const result = run(dir);
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the browser test red.`);
process.exit(bad ? 1 : 0);
