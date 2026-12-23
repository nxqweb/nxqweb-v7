// CONTROL RUN for scripts/test-static-seo.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the static-SEO helper, the parked builder patch and the template to a throwaway
// folder, breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
// For patch rules, "red" must be a check about the RULE (a mutated patch is also a corrupt patch, and failing only "applies cleanly" does not count).
// One rule is also run in a real browser when PW_FROM is set (the script that adds a second copy of the structured data).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const helper = "supabase/functions/_shared/static-seo.mjs";
const patch = "docs/drafts/function-patches/build-business-website.static-seo.patch";
const copy = [
  "scripts/test-static-seo.mjs", helper, "supabase/functions/_shared/site-options.mjs", "supabase/functions/build-business-website/index.ts", patch, "docs/drafts/patches/15_builder_brand.patch",
  "templates/business-v1/index.html", "templates/business-v1/app.js",
];
const mutants = [
  ["values are no longer HTML-escaped", helper, `const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");`, `const esc = (text) => text;`],
  ["'<' is no longer escaped in the structured data (a value could close its own tag)", helper, `.replace(/</g, "\\\\u003c")`, ``],
  ["text is no longer cut to size", helper, `.replace(/\\s+/g, " ").trim().slice(0, max);`, `.replace(/\\s+/g, " ").trim();`],
  ["control characters are no longer flattened", helper, `(ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch)`, `ch`],
  ["a placeholder that appears twice (or not at all) is still changed", helper, `const once = (html, needle) => html.split(needle).length === 2;`, `const once = (html, needle) => html.includes(needle);`],
  ["share tags and structured data are written even when SEO is switched off", helper, `if (head !== null && f.seoEnabled !== false) {`, `if (head !== null) {`],
  ["with one service the second hero card is left with filler text", helper, ` id="hero-card-alt" hidden><span>02</span><strong></strong><small></small></div>'`, ` id="hero-card-alt"><span>02</span><strong>Simple next steps</strong><small></small></div>'`],
  ["accents, emoji and other scripts are damaged when the page is saved", helper, `const bytes = new TextEncoder().encode(text);`, `const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0) & 255);`],
  ["the page's own script adds a second structured-data block", "templates/business-v1/app.js", `  if (present('script#nxq-ld')) return;\n`, ``],
  ["the page's own script adds a second set of share tags", "templates/business-v1/app.js", `  if (!present('meta[property="og:title"]')) addMeta('property', 'og:title', title);`, `  addMeta('property', 'og:title', title);`],
  ["a template edit removes a placeholder (the guard must notice instead of silently skipping)", "templates/business-v1/index.html", `<title>Terium-Business Site</title>`, `<title>Business Site</title>`],
  ["the patch applies the real text BEFORE the existing options step", patch, `+      const page = applyStaticSeoToBase64(applyStaticOptionsToBase64(fetched, pageOptions), staticFacts);`, `+      const page = applyStaticSeoToBase64(fetched, staticFacts); applyStaticOptionsToBase64(fetched, pageOptions);`],
  ["the patch can fail a build over the real text", patch, `+      content = page.base64;\n`, `+      content = page.base64; if (page.seo.skipped.length) throw new Error("x");\n`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-static-seo-control-"));
function stage(dir) { for (const rel of copy) { const to = path.join(dir, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(rel, to); } }
const run = (dir) => spawnSync("node", ["scripts/test-static-seo.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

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
    const caught = result.status !== 0 && (file === patch ? fails.some((l) => !/applies cleanly|TOGETHER/.test(l)) : fails.length > 0);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
  // one rule in a real browser: the page's own script must not add a second structured-data block
  if (process.env.PW_FROM) {
    const dir = path.join(root, "browser"); fs.cpSync("templates/business-v1", path.join(dir, "templates/business-v1"), { recursive: true });
    const app = path.join(dir, "templates/business-v1/app.js"); const text = fs.readFileSync(app, "utf8"); const from = "  if (present('script#nxq-ld')) return;\n";
    if (text.split(from).length !== 2) { bad += 1; console.log("FAIL  browser mutant: text not found exactly once"); }
    else {
      fs.writeFileSync(app, text.replace(from, ""));
      const result = spawnSync("node", ["scripts/manual/static-seo-e2e.mjs"], { encoding: "utf8", timeout: 240000, env: { ...process.env, TEMPLATE_DIR: path.join(dir, "templates/business-v1") } });
      const caught = result.status !== 0 && /^FAIL.*NO second copy/m.test(result.stdout);
      if (!caught) bad += 1;
      console.log(`${caught ? "PASS" : "FAIL"}  the REAL-BROWSER test goes red when: the page's own script adds a second structured-data block`);
    }
  }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
