// Offline (no browser) guard for the client LOGO and BACKGROUND support in templates/business-v1, 2026-12-02. The behaviour itself is proven in a real browser by
// scripts/manual/business-brand-e2e.mjs (needs Playwright, so it is not part of CI); this keeps the rules that matter from being deleted by accident:
// strict file-name allowlists, nothing built from config text as markup, the body not hiding the background, the stacked hero cards, size budgets, and the contract doc.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const dir = "templates/business-v1";
const app = fs.readFileSync(`${dir}/app.js`, "utf8");
const css = fs.readFileSync(`${dir}/styles.css`, "utf8");
const html = fs.readFileSync(`${dir}/index.html`, "utf8");
const headers = fs.readFileSync(`${dir}/_headers`, "utf8");

const logoRe = /const LOGO_SRC = (\/.+\/i);/.exec(app)?.[1];
const bgRe = /const BACKGROUND_SRC = (\/.+\/i);/.exec(app)?.[1];
const toRegExp = (literal) => { const i = literal.lastIndexOf("/"); return new RegExp(literal.slice(1, i), literal.slice(i + 1)); };
check("the logo path allowlist exists and accepts only ./brand/logo.(png|webp|jpg|jpeg)", Boolean(logoRe) && (() => { const r = toRegExp(logoRe); return ["./brand/logo.png", "./brand/logo.webp", "./brand/logo.jpg", "./brand/logo.jpeg"].every((v) => r.test(v)) && ["https://x/logo.png", "//x/logo.png", "./brand/../logo.png", "./brand/logo.svg", "./brand/logo.png?x=1", "./gallery/logo.png", "/brand/logo.png", "./brand/logo.png\" onerror=\"x", "./brand/logo.png\n"].every((v) => !r.test(v)); })());
check("the background path allowlist exists and accepts only ./brand/background.(png|webp|jpg|jpeg)", Boolean(bgRe) && (() => { const r = toRegExp(bgRe); return ["./brand/background.png", "./brand/background.webp", "./brand/background.jpg"].every((v) => r.test(v)) && ["https://x/b.png", "./brand/../b.png", "./brand/background.svg", "./gallery/background.png", "./brand/background.png\"); background: url(\"x"].every((v) => !r.test(v)); })());
check("both allowlists are really applied before a path is used", /!LOGO_SRC\.test\(logo\.src\)/.test(app) && /BACKGROUND_SRC\.test\(background\.src\)/.test(app));
check("only the four named background styles are accepted, and 'ambient' (the default look) draws nothing extra", /BACKGROUND_STYLES = new Set\(\['ambient', 'aurora', 'grid', 'spotlight'\]\)/.test(app) && /BACKGROUND_STYLES\.has\(background\.style\) && background\.style !== 'ambient'/.test(app));
check("the dimming is clamped to 0 to 0.85 and raised automatically for bright pictures", /Math\.min\(0\.85, Math\.max\(0,/.test(app) && /function readableDim/.test(app) && /readableDim\(probe, dim\)/.test(app) && /nxq-mode-change/.test(app));
check("a logo or background only appears after the picture really loaded (a missing file leaves the page as it was)", /probe\.onload = \(\) => \{[\s\S]*headerPlate\.hidden = false/.test(app) && /probe\.onload = \(\) => \{[\s\S]*layer\.hidden = false/.test(app));
check("brand values are never turned into markup: no innerHTML, outerHTML, insertAdjacentHTML or eval on any brand code path", (() => { const brand = app.slice(app.indexOf("// ---- Brand:"), Math.min(...[app.indexOf("// Reviews: only"), app.indexOf("function render()")].filter((i) => i >= 0))); return !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(brand); })());
check("the logo and background are only ever same-site files (no remote address is built anywhere in the brand code)", (() => { const brand = app.slice(app.indexOf("// ---- Brand:"), Math.min(...[app.indexOf("// Reviews: only"), app.indexOf("function render()")].filter((i) => i >= 0))); return !/https?:\/\//.test(brand) && /img-src 'self'/.test(headers); })());
check("the page body steps aside so a brand background is not painted over", /html\[data-bg\] body \{ background: transparent; \}/.test(css) && /html\[data-bg="image"\] \.site-bg::after/.test(css));
check("the hero cards stack on tablet and phone so they cannot cover each other", /@media \(max-width: 900px\) \{[^}]*\.hero-visual \{[^}]*flex-direction: column/.test(css) && /\.visual-card \{ position: relative; inset: auto;/.test(css));
check("the logo plate has light and dark tones and the hero hides the filler cards when a logo is shown", /\.brand-logo-plate\[data-tone="light"\]/.test(css) && /\.hero-logo-plate\[data-tone="dark"\]/.test(css) && /\.hero-visual\.has-logo \.visual-card \{ display: none; \}/.test(css));
check("the HTML has every hook the brand code needs", ["site-bg", "brand-logo-plate", "brand-logo", "brand-mark", "hero-logo-plate", "hero-logo", "hero-card-main", "hero-card-alt", "about-mark"].every((id) => html.includes(`id="${id}"`)));
check("the letter mark is the business's own first letter, and the hero cards use the business's own services", /text\('brand-mark', mark\)/.test(app) && /renderHeroCards\(services\)/.test(app));
check("size budgets hold (app.js under 40 KB, styles.css under 60 KB; the quality validator allows 100 and 180)", fs.statSync(`${dir}/app.js`).size < 40 * 1024 && fs.statSync(`${dir}/styles.css`).size < 60 * 1024);
check("the contract is documented and says the build and upload pieces are NOT live", fs.existsSync("docs/BUSINESS_SITE_BRAND_PLAN.md") && /NOT live/.test(fs.readFileSync("docs/BUSINESS_SITE_BRAND_PLAN.md", "utf8")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll business template brand checks passed (offline).");
process.exit(failures ? 1 : 0);
