// CONTROL RUN for scripts/test-scroll-effects.mjs (2026-12-07). Breaks ONE rule at a time in a throwaway copy and demands the test goes red. The untouched copy must stay green.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["supabase/functions/_shared/site-languages.mjs", "supabase/functions/_shared/design-mixer.mjs", "templates/business-v2/styles.css", "templates/business-v2/app.js", "supabase/functions/build-business-website/index.ts", "supabase/functions/_shared/site-options.mjs", "src/pages/ClientPortal.tsx", "src/components/ScrollEffectsPicker.tsx", "src/lib/websiteBrief.ts"];
const mutants = [
  ["the reveal rule freezes the link-card hover lift", "templates/business-v2/styles.css", ".link-card.reveal.is-visible:hover, html[data-reveal=\"on\"] .link-card.reveal.is-visible:focus-visible { transform: translateY(-2px);", ".link-card.reveal.is-visible:hover, html[data-reveal=\"on\"] .link-card.reveal.is-visible:focus-visible { transform: none;"],
  ["the builder never writes the setting into the site config", "supabase/functions/build-business-website/index.ts", "scrollEffects: siteOptions.scroll_effects,", ""],
  ["the Edge helper no longer reads the report line", "supabase/functions/_shared/site-options.mjs", 'LABEL_TO_SCROLL_EFFECTS.get(String(read("Scroll effects") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.scroll_effects', "DEFAULT_SITE_OPTIONS.scroll_effects"],
  ["the Edge helper accepts any text from the plan", "supabase/functions/_shared/site-options.mjs", "SCROLL_EFFECTS.includes(source.scroll_effects) ? source.scroll_effects : DEFAULT_SITE_OPTIONS.scroll_effects", "source.scroll_effects ?? DEFAULT_SITE_OPTIONS.scroll_effects"],
  ["the template accepts any value", "templates/business-v2/app.js", "SCROLL_EFFECT_KEYS.includes(design?.scrollEffects) ? design.scrollEffects : 'off'", "design?.scrollEffects || 'off'"],
  ["reveal is started before render() so script-made cards are missed", "templates/business-v2/app.js", "if (document.documentElement.dataset.scroll === 'gentle') startScrollReveal();", ""],
  ["reduced motion is ignored", "templates/business-v2/app.js", "if (calm || typeof IntersectionObserver !== 'function') return;", "if (typeof IntersectionObserver !== 'function') return;"],
  ["a browser with no IntersectionObserver hides content forever", "templates/business-v2/app.js", "if (calm || typeof IntersectionObserver !== 'function') return;", "if (calm) return;"],
  ["blocks are hidden before the script has run", "templates/business-v2/styles.css", 'html[data-reveal="on"] .reveal {', ".reveal {"],
  ["the CSS no longer forces visibility under reduced motion", "templates/business-v2/styles.css", '@media (prefers-reduced-motion: reduce) { html[data-reveal="on"] .reveal { opacity: 1;', '@media (prefers-reduced-motion: reduce) { html[data-reveal="on"] .reveal { opacity: 0;'],
  ["blocks are watched forever", "templates/business-v2/app.js", "seen.unobserve(entry.target);", ""],
  ["the brief writes the line even for the default", "src/lib/websiteBrief.ts", 'normalizeScrollEffects(options.scrollEffects) !== "off" ? [', 'true ? ['],
  ["the brief stops reading the setting back", "src/lib/websiteBrief.ts", 'scrollEffects: scrollEffectsFromLabel(read("Scroll effects")),', 'scrollEffects: "off",'],
  ["the setup form forgets to show the picker", "src/pages/ClientPortal.tsx", "                <ScrollEffectsPicker onChange={setScrollEffects} value={scrollEffects} />\n", ""],
  ["the draft forgets the setting", "src/pages/ClientPortal.tsx", "siteStyle, scrollEffects, colourNotes,\n", "siteStyle, colourNotes,\n"],
  ["the picker loads a real picture", "src/components/ScrollEffectsPicker.tsx", '<span><strong>', '<img src="/x.png" alt="" /><span><strong>'],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "scroll-effects-control-"));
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
const run = (dir) => spawnSync(process.execPath, [path.resolve("scripts/test-scroll-effects.mjs")], { env: { ...process.env, SCROLL_ROOT: dir }, encoding: "utf8" });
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
