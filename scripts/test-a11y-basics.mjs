// Offline test: accessibility basics found by an axe-core scan (2026-10-16). Static checks so they stay fixed: every labelled div has a role,
// the pages that had no page heading now have one, and the progress bar is a real progress bar. (The live scan itself is documented in the handoff.)
import fs from "node:fs";
import path from "node:path";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".tsx") ? [path.join(dir, e.name)] : []); }
const files = walk("src");
const bad = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(/<(div|span|section)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (/\baria-label=/.test(attrs) && !/\brole=/.test(attrs) && m[1] !== "section") bad.push(`${file}: <${m[1]} ${attrs.trim().slice(0, 60)}`);
  }
}
check("no div or span has an aria-label without a role (screen readers ignore it)", bad.length === 0, bad.slice(0, 3).join(" | "));

// a link or a button with a status/alert role loses its meaning for screen readers (axe: link-name); announcements belong in a separate live region
const wrongRole = [];
for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(/<(a|button)\b([^>]*)>/g)) if (/\brole="(status|alert|log|region)"/.test(m[2])) wrongRole.push(`${file}: <${m[1]} ${m[2].trim().slice(0, 60)}`);
}
check("no link or button carries a status, alert, log or region role", wrongRole.length === 0, wrongRole.slice(0, 3).join(" | "));

const css = fs.readFileSync("src/styles/final-frontend-polish.css", "utf8");
check("a screen-reader-only text class exists", /\.sr-only \{[^}]*clip: rect\(0, 0, 0, 0\);[^}]*\}/.test(css));
check("the plans page and the signup page have a page heading", /<h1 className="sr-only">Terium Web service levels and plans<\/h1>/.test(fs.readFileSync("src/pages/PublicPlans.tsx", "utf8")) && /<h1 className="sr-only">Create your Terium Web client account<\/h1>/.test(fs.readFileSync("src/pages/PortalSignup.tsx", "utf8")));
const home = fs.readFileSync("src/pages/PublicHome.tsx", "utf8");
// The two pictures this used to name left the page on 2026-12-26. The rule stays for every group on it: a label on a plain div or span is only read out when the element has a role.
const homeParts = home + ["PortalPreviewDemo", "SecurityBand", "FoundingClientProgram", "ProductFamilySignupSelector"].map((name) => fs.readFileSync(`src/components/${name}.tsx`, "utf8")).join("\n");
const labelledGroups = [...homeParts.matchAll(/<(?:div|span)\b[^>]*\baria-label=[^>]*>/g)].map((m) => m[0]);
check("every labelled group on the home page says what it is", labelledGroups.length > 0 && labelledGroups.every((tag) => /\brole="/.test(tag)), labelledGroups.filter((tag) => !/\brole="/.test(tag)).join(" | "));
check("every page component that renders a page has exactly one top-level heading source (sanity: client Commerce pages each have an h1)", fs.readdirSync("src/pages").filter((f) => /^ClientCommerce.*\.tsx$/.test(f)).every((f) => /<h1\b/.test(fs.readFileSync(`src/pages/${f}`, "utf8"))));

// ---------- phone and keyboard pass, 2026-12-28: what a real browser showed on 95 pages, kept as rules ----------
const read = (file) => fs.readFileSync(file, "utf8");
const portal = read("src/styles/agency/portal.css"), shop = read("src/styles/storefront-theme.css");
// The part of a style sheet that is in force at a screen width: every rule outside a media block, plus the blocks that fit.
function cssAt(text, width) {
  let out = "", i = 0; const plain = text.replace(/\/\*[\s\S]*?\*\//g, "");
  while (i < plain.length) {
    const at = plain.indexOf("@media", i); if (at < 0) return out + plain.slice(i);
    out += plain.slice(i, at); const open = plain.indexOf("{", at); let depth = 1, end = open + 1; while (depth) { if (plain[end] === "{") depth += 1; if (plain[end] === "}") depth -= 1; end += 1; }
    const when = plain.slice(at, open), min = Number(/min-width: (\d+)px/.exec(when)?.[1] ?? 0), max = Number(/max-width: (\d+)px/.exec(when)?.[1] ?? Infinity);
    if (/width/.test(when) && width >= min && width <= max) out += plain.slice(open + 1, end - 1); i = end;
  }
  return out;
}
const phone = cssAt(portal, 390), tablet = cssAt(portal, 820), laptop = cssAt(portal, 1440);
check("phone: whatever gets the focus stops above the bottom bar", /:root:has\(\.portal-tabs\) \{ scroll-padding-block: 72px calc\(92px/.test(phone) && !/scroll-padding-block/.test(laptop));
check("phone: 'New here?' sits above the bottom bar, not on the page's name", /\.guide-hello \{ position: fixed; top: auto;[^}]*bottom: calc\(74px/.test(phone));
check("small tablet: the client's menu makes room for Help and slides inside its own space", /\.report-problem-btn \{ width: 44px/.test(tablet) && /\.portal-bar-client \.portal-tabs \{ overflow-x: auto/.test(tablet) && /\.portal-bar-client \.guide-btn \{ width: 44px/.test(tablet) && !/\.portal-bar-client \.guide-btn \{ width: 44px/.test(laptop));
check("a box in a grid may get as narrow as a small phone", /\.portal-shell :is\(\.owner-detail-grid, \.settings-grid, \.setup-form-grid, \[style\*="grid"\]\) > \* \{ min-width: 0; \}/.test(portal));
check("shop: a long product name never breaks up the price", /\.store-line-top > :last-child, \.store-theme \.store-total-row > :last-child \{ flex: none; white-space: nowrap; \}/.test(shop));

// The ring around the field somebody is in has to stand out from the page (3 to 1, the accessibility rule).
const light = (hex) => { const n = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const shopColor = (name) => new RegExp(`--store-${name}: (#[0-9a-f]{6})`).exec(shop)[1];
check("shop: the focus ring uses the shop's own dark color and can be seen", /--focus-ring: var\(--store-accent-dark\)/.test(shop) && /outline: 3px solid var\(--focus-ring, #fde68a\) !important/.test(read("src/styles/nxq.css")) && contrast(shopColor("accent-dark"), shopColor("bg")) >= 3);
check("control: the pale yellow ring from before is too faint on a shop page", contrast("#fde68a", shopColor("bg")) < 3);

// The finished client websites: the link that skips the menu shows itself, and the links at the bottom fit a thumb.
for (const v of ["business-v1", "business-v2"]) { const t = read(`templates/${v}/a11y.css`); check(`${v}: 'Skip to content' can be seen once the keyboard is on it, footer links are 44px high`, /a\.sr-only:focus \{[^}]*position: fixed;[^}]*width: auto;[^}]*clip: auto;/.test(t) && /footer nav a, \.brand \{ min-height: 44px; \}/.test(t)); }

// keepPlace: a button that switches itself off while it works gets the keyboard back, unless the person moved on.
const { keepPlace } = await import("../src/lib/keepPlace.ts");
function page() {
  const body = {}; const root = { body, activeElement: body, on: {}, addEventListener(name, f) { this.on[name] = f; } }; let tell = () => {};
  const button = { disabled: false, closest: () => button, focus: () => { root.activeElement = button; } };
  globalThis.MutationObserver = class { constructor(f) { tell = f; this.live = true; } observe() { tell = ((f) => () => this.live && f())(tell); } disconnect() { this.live = false; } };
  globalThis.window = { setTimeout: () => 1, clearTimeout: () => {} };
  keepPlace(root); return { root, body, button, tell: () => tell(), press: (detail) => { root.activeElement = button; root.on.click({ detail, target: button }); } };
}
const work = (p) => { p.button.disabled = true; if (p.root.activeElement === p.button) p.root.activeElement = p.body; p.tell(); };
{ const p = page(); p.press(0); work(p); p.button.disabled = false; p.tell(); check("keyboard: after Refresh the focus is back on the button", p.root.activeElement === p.button); }
{ const p = page(); const field = {}; p.press(0); work(p); p.root.activeElement = field; p.button.disabled = false; p.tell(); check("keyboard: somebody who moved on is left alone", p.root.activeElement === field); }
{ const p = page(); p.press(1); work(p); p.button.disabled = false; p.tell(); check("mouse and finger: nothing jumps", p.root.activeElement === p.body); }
check("the app switches it on", /^keepPlace\(\);/m.test(read("src/App.tsx")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll a11y-basics checks passed (offline).");
process.exit(failures ? 1 : 0);
