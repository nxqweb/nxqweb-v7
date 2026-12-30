// Offline test (2026-12-07): the list of look names ("themes") is written out in many places (plan schema, planner, builder, AI desk, example sites, both
// templates' scripts) and each look needs CSS in both templates, dark AND light. Adding a look and missing one place makes a build silently fall back to the
// default look, or a client's light mode lose its colours. This test keeps all of them in step, and works for any number of looks. Controls break each rule.
import fs from "node:fs";

let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const DEFAULT_THEME = "midnight_blue";
const keysIn = (text) => [...text.matchAll(/["']([a-z]+_[a-z]+)["']/g)].map((m) => m[1]);
const listAfter = (text, anchor) => { // the quoted keys inside the [...] that follows the anchor
  const i = text.indexOf(anchor); if (i < 0) return null;
  const open = text.indexOf("[", i); const close = text.indexOf("]", open);
  return open < 0 || close < 0 ? null : keysIn(text.slice(open, close));
};
const unionAfter = (text, anchor) => { // keys in a TypeScript union "a" | "b" | "c";
  const i = text.indexOf(anchor); if (i < 0) return null;
  const end = text.indexOf(";", i); return keysIn(text.slice(i, end));
};

const sources = () => ({
  "plan schema (generate-business-build-plan)": listAfter(read("supabase/functions/generate-business-build-plan/index.ts"), "const allowedThemeKeys"),
  "planner (prepare-build-plan)": listAfter(read("supabase/functions/prepare-build-plan/index.ts"), "const supportedThemes"),
  "builder (build-business-website)": listAfter(read("supabase/functions/build-business-website/index.ts"), "const supportedThemeKeys"),
  "client's own theme pick (site-options.mjs)": listAfter(read("supabase/functions/_shared/site-options.mjs"), "export const SITE_THEME_KEYS"),
  "AI desk (aiDesk.ts)": listAfter(read("src/lib/aiDesk.ts"), "export const DESK_THEMES"),
  "AI desk check (aiDeskCheck.ts)": listAfter(read("src/lib/aiDeskCheck.ts"), "export const DESK_THEMES"),
  "example sites type (exampleSites.ts)": unionAfter(read("src/lib/exampleSites.ts"), "export type ExampleTheme"),
  "template v1 script": listAfter(read("templates/business-v1/app.js"), "const allowedThemes"),
  "template v2 script": listAfter(read("templates/business-v2/app.js"), "const allowedThemes"),
});
const cssProblems = (css, themes) => {
  const out = [];
  for (const t of themes.filter((k) => k !== DEFAULT_THEME)) {
    if (!css.includes(`:root[data-theme="${t}"]`)) out.push(`${t}: dark rule missing`);
    if (!css.includes(`:root[data-mode="light"][data-theme="${t}"]`)) out.push(`${t}: light rule missing`);
  }
  return out;
};
const cssV1 = read("templates/business-v1/styles.css");
const cssV2 = read("templates/business-v2/styles.css");

const evaluate = (src, v1 = cssV1, v2 = cssV2) => {
  const names = Object.keys(src);
  const missing = names.filter((n) => !src[n] || src[n].length === 0);
  const ref = (src["plan schema (generate-business-build-plan)"] || []).slice().sort().join(",");
  const different = names.filter((n) => src[n] && src[n].slice().sort().join(",") !== ref);
  const themes = src["plan schema (generate-business-build-plan)"] || [];
  return {
    found: missing.length === 0,
    same: different.length === 0,
    default: themes.includes(DEFAULT_THEME),
    noDupes: names.every((n) => !src[n] || new Set(src[n]).size === src[n].length),
    cssV1: cssProblems(v1, themes).length === 0,
    cssV2: cssProblems(v2, themes).length === 0,
    detail: { missing, different, v1: cssProblems(v1, themes), v2: cssProblems(v2, themes) },
  };
};
const real = evaluate(sources());
check("every place that lists the looks was found and is not empty", real.found);
check("every place lists exactly the same looks", real.same);
check(`the default look (${DEFAULT_THEME}) is one of them`, real.default);
check("no look is listed twice in one place", real.noDupes);
check("template v1 has dark and light colours for every non-default look", real.cssV1);
check("template v2 has dark and light colours for every non-default look", real.cssV2);
if (!real.found || !real.same || !real.cssV1 || !real.cssV2) console.log(JSON.stringify(real.detail));

// ---- controls: planted bugs must turn the matching rule red ----
const ctl = (label, key, result) => check(`control: ${label}`, result[key] === false);
const base = () => sources();
{ const s = base(); s["builder (build-business-website)"] = s["builder (build-business-website)"].filter((k) => k !== "royal_violet"); ctl("a look is missing from the builder", "same", evaluate(s)); }
{ const s = base(); s["AI desk (aiDesk.ts)"] = [...s["AI desk (aiDesk.ts)"], "sunset_orange"]; ctl("a new look is added in only one place", "same", evaluate(s)); }
{ const s = base(); s["planner (prepare-build-plan)"] = null; ctl("a list can no longer be found (renamed constant)", "found", evaluate(s)); }
{ const s = base(); s["template v2 script"] = []; ctl("a list is empty", "found", evaluate(s)); }
{ const s = base(); for (const k of Object.keys(s)) s[k] = s[k].filter((x) => x !== DEFAULT_THEME); ctl("the default look is removed everywhere", "default", evaluate(s)); }
{ const s = base(); s["template v1 script"] = [...s["template v1 script"], "forest_emerald"]; ctl("a look is listed twice", "noDupes", evaluate(s)); }
ctl("template v2 loses a dark rule", "cssV2", evaluate(base(), cssV1, cssV2.replace(':root[data-theme="forest_emerald"]', ':root[data-theme="forest_x"]')));
ctl("template v1 loses a light rule", "cssV1", evaluate(base(), cssV1.replace(':root[data-mode="light"][data-theme="royal_violet"]', ':root[data-mode="light"][data-theme="royal_x"]'), cssV2));
{ const s = base(); for (const k of Object.keys(s)) s[k] = [...s[k], "sunset_orange"]; ctl("a look is added everywhere but has no CSS", "cssV2", evaluate(s)); }

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll theme-registry checks passed.");
