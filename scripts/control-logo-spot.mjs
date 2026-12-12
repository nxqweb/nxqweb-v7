// CONTROL RUN for scripts/test-logo-spot.mjs (2026-12-06). Copies the files the test reads to a throwaway folder, breaks ONE rule at a time, and demands the test goes red
// for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const files = ["templates/business-v2/app.js", "templates/business-v2/index.html", "templates/business-v2/styles.css", "supabase/functions/build-business-website/index.ts", "supabase/functions/_shared/site-options.mjs", "src/pages/ClientPortal.tsx", "src/components/LogoSpotPicker.tsx", "src/lib/websiteBrief.ts"];
const mutants = [
  ["the default look changes (the big panel is dropped)", "templates/business-v2/app.js", `const bigPanel = spot === 'header_panel';`, `const bigPanel = false;`],
  ["'top bar only' still shows the big panel", "templates/business-v2/app.js", `const bigPanel = spot === 'header_panel';`, `const bigPanel = spot === 'header_panel' || spot === 'header';`],
  ["'behind' never switches the extra logo on", "templates/business-v2/app.js", `      extraPlate.hidden = false;\n`, ``],
  ["the hero is never marked, so the centred layout never applies", "templates/business-v2/app.js", `      document.querySelector('.hero')?.setAttribute('data-logo-spot', spot);\n`, ``],
  ["an unknown spot is accepted instead of falling back", "templates/business-v2/app.js", `LOGO_SPOTS.includes(spotValue) ? spotValue : 'header_panel'`, `spotValue`],
  ["the logo shows without checking the safe address", "templates/business-v2/app.js", `if (!logo || typeof logo.src !== 'string' || !LOGO_SRC.test(logo.src)) return;`, `if (!logo || typeof logo.src !== 'string') return;`],
  ["the template stops getting the chosen spot", "templates/business-v2/app.js", `renderLogo(business, brand, design?.logoSpot);`, `renderLogo(business, brand);`],
  ["the template forgets one spot", "templates/business-v2/app.js", `['header_panel', 'header', 'behind', 'centered']`, `['header_panel', 'header', 'behind']`],
  ["the extra logo ships visible on every site", "templates/business-v2/index.html", `id="hero-logo-extra" aria-hidden="true" hidden>`, `id="hero-logo-extra" aria-hidden="true">`],
  ["a hidden extra logo can still show", "templates/business-v2/styles.css", `.hero-logo-extra[hidden] { display: none; }\n`, ``],
  ["the faded logo can be clicked", "templates/business-v2/styles.css", `opacity: .16; pointer-events: none; }`, `opacity: .16; }`],
  ["the faded logo gets a visible plate again", "templates/business-v2/styles.css", `padding: 0; border: 0; background: none; box-shadow: none;`, `padding: 36px;`],
  ["the centred look has no rule", "templates/business-v2/styles.css", `.hero[data-logo-spot="centered"] .hero-logo-extra {`, `.hero[data-logo-spot="centeredX"] .hero-logo-extra {`],
  ["the builder never writes the spot into the site config", "supabase/functions/build-business-website/index.ts", `      logoSpot: siteOptions.logo_spot,\n`, ``],
  ["the Edge helper no longer reads the report line", "supabase/functions/_shared/site-options.mjs", `logo_spot: LABEL_TO_LOGO_SPOT.get(String(read("Logo spot") ?? "").trim().toLowerCase()) ?? DEFAULT_SITE_OPTIONS.logo_spot,`, `logo_spot: DEFAULT_SITE_OPTIONS.logo_spot,`],
  ["the Edge helper accepts any text as a spot from the plan", "supabase/functions/_shared/site-options.mjs", `logo_spot: LOGO_SPOTS.includes(source.logo_spot) ? source.logo_spot : DEFAULT_SITE_OPTIONS.logo_spot,`, `logo_spot: source.logo_spot ?? DEFAULT_SITE_OPTIONS.logo_spot,`],
  ["a label drifts between the brief and the Edge helper", "supabase/functions/_shared/site-options.mjs", `["top bar only", "header"]`, `["top bar alone", "header"]`],
  ["the setup form forgets to show the picker", "src/pages/ClientPortal.tsx", `                <LogoSpotPicker onChange={setLogoSpot} value={logoSpot} />\n`, ``],
  ["one report builder forgets the spot", "src/pages/ClientPortal.tsx", `background, colourNotes, logoSpot, siteStyle, scrollEffects }),\n        ...signupAnswerLines(signupAnswers),\n        \`\`,\n        \`Lead handling rules:\`,\n        \`Preferred`, `background, colourNotes }),\n        ...signupAnswerLines(signupAnswers),\n        \`\`,\n        \`Lead handling rules:\`,\n        \`Preferred`],
  ["the draft forgets the spot", "src/pages/ClientPortal.tsx", `background, logoSpot, siteStyle, scrollEffects, colourNotes,\n`, `background, siteStyle, scrollEffects, colourNotes,\n`],
  ["the picker loads a real picture", "src/components/LogoSpotPicker.tsx", `<span className="ls-bar">`, `<img src="/logo.png" alt="" /><span className="ls-bar">`],
];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "logo-spot-control-"));
function stage(name, mutant) {
  const dir = path.join(tmp, name);
  for (const f of files) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
  if (mutant) {
    const [, file, from, to] = mutant;
    const target = path.join(dir, file);
    const text = fs.readFileSync(target, "utf8");
    if (!text.includes(from)) { console.log(`SETUP ERROR  the text to break is not in ${file}: ${from.slice(0, 70)}`); process.exit(2); }
    fs.writeFileSync(target, text.split(from).join(to));
  }
  return dir;
}
const run = (dir) => spawnSync(process.execPath, ["--experimental-strip-types", "scripts/test-logo-spot.mjs"], { env: { ...process.env, LOGO_SPOT_ROOT: dir }, encoding: "utf8" });
let bad = 0;
const clean = run(stage("clean"));
if (clean.status !== 0) { bad += 1; console.log("FAIL  the untouched copy is not green\n" + clean.stdout.split("\n").filter((l) => l.startsWith("FAIL")).join("\n")); } else console.log("PASS  the untouched copy is green");
mutants.forEach((m, i) => {
  const r = run(stage(`m${i}`, m));
  if (r.status === 0) { bad += 1; console.log(`FAIL  NOT CAUGHT: ${m[0]}`); } else console.log(`PASS  caught: ${m[0]}`);
});
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) { console.log(`\n${bad} control(s) failed.`); process.exit(1); }
console.log(`\nAll ${mutants.length + 1} controls behaved (offline).`);
