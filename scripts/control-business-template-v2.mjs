// CONTROL RUN for scripts/test-business-template-v2.mjs (2026-12-03). A test that cannot fail proves nothing, so this copies the two templates and the builder to a throwaway folder,
// breaks ONE rule at a time, and demands the test goes red for each. The untouched copy must stay green. The repo is never changed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const v2 = "templates/business-v2";
const builder = "supabase/functions/build-business-website/index.ts";
const copyDirs = ["templates/business-v1", v2];
const copyFiles = ["scripts/test-business-template-v2.mjs", builder];
const mutants = [
  ["a page file is deleted", "DELETE", `${v2}/about.html`],
  ["a menu link points at a page that does not exist", `${v2}/index.html`, `<a href="./services.html" data-page="services">`, `<a href="./servicez.html" data-page="services">`],
  ["a second page also claims id=\"contact\" (the lead form would land on the wrong page)", `${v2}/services.html`, `<section class="section-shell cta-band">`, `<section class="section-shell cta-band" id="contact">`],
  ["two things on a page share one id", `${v2}/about.html`, `id="page-heading"`, `id="about"`],
  ["the page forgets which page it is", `${v2}/contact.html`, `<body data-page="contact">`, `<body>`],
  ["an in-page link points at nothing", `${v2}/index.html`, `href="#main-content"`, `href="#main-contentx"`],
  ["an inline script sneaks into a page", `${v2}/contact.html`, `<script type="module" src="./app.js"></script>`, `<script>window.x = 1</script><script type="module" src="./app.js"></script>`],
  ["a page grows past its size budget", `${v2}/index.html`, `</body>`, `<!-- ${"x".repeat(9000)} --></body>`],
  // The builder is either parked (names only business-v1) or adopted (picks the folder through an allowlist); break whichever form is in the repo.
  fs.readFileSync(builder, "utf8").includes("templates/business-v1/")
    ? ["the builder starts reading v2 before the owner approves adoption", builder, `templates/business-v1/`, `templates/business-v2/`]
    : ["the builder's allowlist of template folders is removed (any folder name could be fetched)", builder, `template !== TEMPLATES.v1 && template !== TEMPLATES.v2`, `false`],
  ["the config can switch Contact off", `${v2}/app.js`, `id === 'home' || id === 'contact' ||`, ``],
  ["a page link takes its address from config text", `${v2}/app.js`, `link.setAttribute('href', PAGE_FILES[id]);`, `link.setAttribute('href', pageEntries(config)[id].file);`],
  ["the default page set grows past Starter's three", `${v2}/app.js`, `DEFAULT_ENABLED = Object.freeze(['home', 'services', 'contact'])`, `DEFAULT_ENABLED = Object.freeze(['home', 'services', 'about', 'contact'])`],
  ["every page gets the same title", `${v2}/app.js`, `document.title = pageText.title;`, `document.title = siteConfig.seo.title;`],
  ["the current page is no longer marked in the menu", `${v2}/app.js`, `setAttribute('aria-current', 'page')`, `setAttribute('data-current', 'page')`],
  ["config text is written into the page as markup", `${v2}/app.js`, `\nrender();`, `\ndocument.body.innerHTML = siteConfig.about.body;\nrender();`],
  ["the logo file-name allowlist is loosened", `${v2}/app.js`, `const LOGO_SRC = /^\\.\\/brand\\/logo\\.(?:png|webp|jpe?g)$/i;`, `const LOGO_SRC = /^\\.\\/brand\\/.*$/i;`],
  ["the shipped config turns About on for Starter", `${v2}/site.config.js`, `{ id: "about", enabled: false }`, `{ id: "about", enabled: true }`],
  ["the menu is hidden on a phone again (the v1 behaviour)", `${v2}/styles.css`, `  /* v2: a multi-page site needs its menu`, `  nav { display: none; }\n  /* v2: a multi-page site needs its menu`],
  ["the lead form drifts away from the v1 copy", `${v2}/lead-form.js`, `const `, `// local edit\nconst `],
  ["the assistant accepts any contact link", `${v2}/assistant.js`, `(?:\\.\\/contact\\.html)?#`, `.*#`],
  ["a switched-off button shows again (the v1 bug: the button style overrides hidden)", `${v2}/styles.css`, `.primary-button[hidden], .secondary-button[hidden], .header-cta[hidden] { display: none; }`, ``],
  ["v1 loses the rule that hides a switched-off button (the dead 'Call now' button comes back)", "templates/business-v1/styles.css", `.primary-button[hidden], .secondary-button[hidden], .header-cta[hidden] { display: none; }`, ``],
  ["the README stops saying it is parked", `${v2}/README.md`, `PARKED, not used by the builder`, `ready`],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-v2-control-"));
function stage(dir) {
  for (const d of copyDirs) fs.cpSync(d, path.join(dir, d), { recursive: true });
  for (const f of copyFiles) { const to = path.join(dir, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(f, to); }
}
const run = (dir) => spawnSync("node", ["scripts/test-business-template-v2.mjs"], { cwd: dir, encoding: "utf8", timeout: 120000 });

let bad = 0;
try {
  const clean = path.join(root, "clean"); stage(clean);
  const base = run(clean);
  const baseOk = base.status === 0 && !/^FAIL/m.test(base.stdout);
  console.log(`${baseOk ? "PASS" : "FAIL"}  untouched copy stays green`);
  if (!baseOk) { bad += 1; console.log(base.stdout.split("\n").filter((l) => /^FAIL/.test(l)).slice(0, 5).join("\n")); }
  mutants.forEach(([name, file, from, to], i) => {
    const dir = path.join(root, `m${i}`); stage(dir);
    const target = path.join(dir, file);
    if (file === "DELETE") fs.rmSync(path.join(dir, from));
    else {
      const text = fs.readFileSync(target, "utf8");
      if (text.split(from).length < 2) { bad += 1; console.log(`FAIL  mutant "${name}": the text to break was not found (the control run is stale)`); return; }
      fs.writeFileSync(target, text.replace(from, () => to));
    }
    const result = run(dir);
    const caught = result.status !== 0 && /^FAIL/m.test(result.stdout);
    if (!caught) bad += 1;
    console.log(`${caught ? "PASS" : "FAIL"}  test goes red when: ${name}`);
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(bad ? `\n${bad} control check(s) failed: the test would not notice a broken rule.` : `\nAll ${mutants.length + 1} control checks passed: each broken rule turned the test red.`);
process.exit(bad ? 1 : 0);
