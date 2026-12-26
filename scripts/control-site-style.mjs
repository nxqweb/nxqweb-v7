// CONTROL RUN for scripts/test-site-style.mjs (2026-12-07). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["supabase/functions/_shared/site-languages.mjs", "supabase/functions/_shared/design-mixer.mjs", "templates/business-v2/app.js", "supabase/functions/build-business-website/index.ts", "supabase/functions/_shared/site-options.mjs", "src/pages/ClientPortal.tsx", "src/components/SiteStylePicker.tsx", "src/lib/websiteBrief.ts"];
const mutants = [
  ["the portal drops the honest note about the newer template", "src/pages/ClientPortal.tsx", "newer multi-page template", "newer thing"],
  ["the builder never writes the style into the site config", "supabase/functions/build-business-website/index.ts", "styleKey: siteOptions.site_style,", ""],
  ["the Edge helper no longer reads the report line", "supabase/functions/_shared/site-options.mjs", 'LABEL_TO_SITE_STYLE.get(String(read("Website style") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.site_style', "DEFAULT_SITE_OPTIONS.site_style"],
  ["the Edge helper accepts any text as a style from the plan", "supabase/functions/_shared/site-options.mjs", "SITE_STYLES.includes(source.site_style) ? source.site_style : DEFAULT_SITE_OPTIONS.site_style", "source.site_style ?? DEFAULT_SITE_OPTIONS.site_style"],
  ["the Edge helper forgets a style", "supabase/functions/_shared/site-options.mjs", 'SITE_STYLES = ["modern", "signature"]', 'SITE_STYLES = ["modern"]'],
  ["the template forgets the signature style", "templates/business-v2/app.js", "const STYLE_KEYS = ['modern', 'signature'];", "const STYLE_KEYS = ['modern'];"],
  ["the template accepts any style", "templates/business-v2/app.js", "STYLE_KEYS.includes(design?.styleKey) ? design.styleKey : 'modern'", "design?.styleKey || 'modern'"],
  ["the brief writes the style line even for the default", "src/lib/websiteBrief.ts", 'normalizeSiteStyle(options.siteStyle) !== "modern" ? [', 'true ? ['],
  ["the brief stops reading the style back", "src/lib/websiteBrief.ts", 'siteStyle: siteStyleFromLabel(read("Website style")),', 'siteStyle: "modern",'],
  ["the redesign text ignores a changed style", "src/lib/websiteBrief.ts", 'normalizeSiteStyle(input.options.siteStyle) !== "modern" || ', ""],
  ["the setup form forgets to show the picker", "src/pages/ClientPortal.tsx", "                <SiteStylePicker onChange={setSiteStyle} value={siteStyle} />\n", ""],
  ["the draft forgets the style", "src/pages/ClientPortal.tsx", "logoSpot, siteStyle, scrollEffects, colourNotes,\n", "logoSpot, colourNotes,\n"],
  ["the picker loads a real picture", "src/components/SiteStylePicker.tsx", '<span className="ls-bar">', '<img src="/x.png" alt="" /><span className="ls-bar">'],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-style-control-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  for (const f of files) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  if (mutant) {
    const [, file, from, to] = mutant;
    const target = path.join(dir, file);
    const text = fs.readFileSync(target, "utf8");
    if (!text.includes(from)) { console.log(`SETUP ERROR  the text to break is not in ${file}: ${from.slice(0, 70)}`); process.exit(2); }
    fs.writeFileSync(target, text.replace(from, to));
  }
  return dir;
}
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-site-style.mjs")], { env: { ...process.env, STYLE_ROOT: dir }, encoding: "utf8" });
let bad = 0;
const base = run(stage("clean", null));
if (base.status !== 0) { bad += 1; console.log("FAIL  the untouched copy is not green\n" + base.stdout); } else console.log("PASS  the untouched copy is green");
for (const m of mutants) {
  const r = run(stage(m[0].replace(/\W+/g, "-").slice(0, 40), m));
  if (r.status === 0) { bad += 1; console.log(`FAIL  the test stayed green when: ${m[0]}`); } else console.log(`PASS  the test goes red when: ${m[0]}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.log(`\n${bad} control(s) failed.`); process.exit(1); }
console.log("\nAll controls behaved: every planted bug was caught.");
