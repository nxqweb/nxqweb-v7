// Offline test (2026-12-21): the six color themes a client can tap ("Bold black and red", "Soft pastel", ...) are real palettes in both client-site templates.
// Checks: every theme sets every color, dark AND light; all text stays readable (WCAG AA, 4.5 to 1) on every surface it sits on; the little swatches on the form are
// colors the site really uses; the themes look different from each other; and no fixed blue is left that would leak into a red or pastel site. Controls break each rule.
import fs from "node:fs";
import { colourThemeOptions } from "../src/lib/websiteBrief.ts";
import { resolveColourMode, SITE_THEME_KEYS, themeKeyFromLabel } from "../supabase/functions/_shared/site-options.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const styles = { v1: fs.readFileSync("templates/business-v1/styles.css", "utf8"), v2: fs.readFileSync("templates/business-v2/styles.css", "utf8") };
const picked = colourThemeOptions.filter((o) => o.value !== "recommend").map((o) => ({ ...o, key: themeKeyFromLabel(o.label) }));
const MODES = ["dark", "light"];

const varsOf = (css, selector) => {
  const from = css.indexOf(`${selector} {`); if (from < 0) return {};
  const open = css.indexOf("{", from);
  return Object.fromEntries([...css.slice(open, css.indexOf("}", open)).matchAll(/(--[a-z0-9-]+):\s*([^;}]+)/g)].map((m) => [m[1], m[2].trim()]));
};
const selectorFor = (key, mode) => (mode === "light" ? `:root[data-mode="light"][data-theme="${key}"]` : `:root[data-theme="${key}"]`);
// What the browser ends up with: the base, then the theme, then the light base, then the light theme (same order as in the file).
// Lines and see-through panels are mixed from --ink and --paper, so those are filled in last, as the browser does.
const palette = (css, key, mode) => { const v = merged(css, key, mode); return Object.fromEntries(Object.entries(v).map(([name, value]) => [name, value.replace(/var\((--[a-z-]+)\)/g, (_all, other) => v[other])])); };
const merged = (css, key, mode) => ({ ...varsOf(css, ":root"), ...varsOf(css, selectorFor(key, "dark")), ...(mode === "light" ? { ...varsOf(css, ':root[data-mode="light"]'), ...varsOf(css, selectorFor(key, "light")) } : {}) });

const rgba = (text) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(text); if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const parts = /^rgba?\(([^)]+)\)$/.exec(text)?.[1].split(",").map(Number); return parts?.length >= 3 ? [parts[0], parts[1], parts[2], parts[3] ?? 1] : null;
};
const over = (top, under) => under.map((c, i) => (i === 3 ? 1 : top[i] * top[3] + c * (1 - top[3])));
const luminance = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

// Every text color against every surface it is used on. Panels, tints and glass are see-through, so they are laid over the page first.
function unreadable(css, key, mode) {
  const v = palette(css, key, mode); const c = (name) => rgba(v[name]); const bad = [];
  const pages = ["--bg", "--bg-top", "--bg-deep"].map(c);
  const surfaces = [...pages, c("--surface"), ...["--panel", "--tint", "--glass", "--header-bg"].flatMap((name) => pages.map((page) => over(c(name), page)))];
  for (const name of ["--text", "--muted", "--accent", "--nav", "--em", "--meta", "--text-soft", "--faint", "--foot"]) {
    const worst = Math.min(...surfaces.map((surface) => contrast(c(name), surface)));
    if (worst < 4.5) bad.push(`${key} ${mode} ${name} ${worst.toFixed(2)}`);
  }
  for (const name of ["--button-start", "--button-end"]) { const ratio = contrast(c("--on-button"), c(name)); if (ratio < 4.5) bad.push(`${key} ${mode} button text on ${name} ${ratio.toFixed(2)}`); }
  return bad;
}
const allUnreadable = (css) => SITE_THEME_KEYS.flatMap((key) => MODES.flatMap((mode) => unreadable(css, key, mode)));
const colorNames = (css) => Object.entries(varsOf(css, ":root")).filter(([name, value]) => !/var\(/.test(value) && name !== "--shadow").map(([name]) => name); // the mixed ones follow by themselves
const unset = (css) => picked.flatMap(({ key }) => MODES.flatMap((mode) => { const own = varsOf(css, selectorFor(key, mode)); return colorNames(css).filter((name) => !(name in own)).map((name) => `${key} ${mode} ${name}`); }));
const strayBlue = (css) => css.split("\n").filter((line) => !/^\s*--|^:root\[data-(theme|mode)/.test(line) && /143, ?211, ?255|181, ?156, ?255|#06101a/i.test(line));

check("the form offers six themes and each one has its own look on the site", picked.length === 6 && picked.every((o) => SITE_THEME_KEYS.includes(o.key)) && new Set(picked.map((o) => o.key)).size === 6);
for (const [name, css] of Object.entries(styles)) {
  check(`template ${name}: each of the six themes sets every color itself, dark and light`, colorNames(css).length >= 21 && unset(css).length === 0, unset(css).slice(0, 5).join("; "));
  check(`template ${name}: all text is readable in every look, dark and light`, allUnreadable(css).length === 0, allUnreadable(css).join("; "));
  check(`template ${name}: no fixed blue is left outside the color lists`, strayBlue(css).length === 0, strayBlue(css)[0]);
}
const paletteLines = (css) => css.split("\n").filter((line) => /^:root(\[data-mode="light"\])?\[data-theme=/.test(line)).join("\n");
check("both templates have the same palettes", paletteLines(styles.v1) === paletteLines(styles.v2) && paletteLines(styles.v1).length > 1000);
const swatchMissing = (options) => options.flatMap((o) => { const used = MODES.flatMap((mode) => Object.values(varsOf(styles.v2, selectorFor(o.key, mode)))); return o.swatches.filter((hex) => !used.includes(hex)).map((hex) => `${o.key} ${hex}`); });
check("every swatch on the form is a color that theme really uses on the site", swatchMissing(picked).length === 0, swatchMissing(picked).join("; "));
check("no two looks share a page color, main color and button, in either mode", MODES.every((mode) => new Set(SITE_THEME_KEYS.map((key) => { const v = palette(styles.v2, key, mode); return [v["--bg"], v["--accent"], v["--button-start"]].join(); })).size === SITE_THEME_KEYS.length));
check("bold black and red really is black and red, with white button text", (() => { const v = palette(styles.v2, "bold_red", "dark"); const [r, g, b] = rgba(v["--button-start"]); return luminance(rgba(v["--bg"])) < 0.01 && r > 150 && g < 60 && b < 80 && v["--on-button"] === "#ffffff"; })());
check("left to us, soft pastel and warm earth open light and the rest open dark; a choice the client made always wins", picked.every((o) => resolveColourMode("recommend", o.key) === (["soft_pastel", "warm_earth"].includes(o.key) ? "light" : "dark")) && picked.every((o) => ["light", "dark", "both"].every((mode) => resolveColourMode(mode, o.key) === mode)));
for (const version of ["v1", "v2"]) {
  const app = fs.readFileSync(`templates/business-${version}/app.js`, "utf8"); const assistant = fs.readFileSync(`templates/business-${version}/assistant.js`, "utf8");
  check(`template ${version}: the theme is set before the mode, so the phone's browser bar takes the theme's page color`, app.indexOf("dataset.theme = themeKey") > 0 && app.indexOf("dataset.theme = themeKey") < app.indexOf("  applyColorMode(design);") && app.includes("getPropertyValue('--bg')"));
  check(`template ${version}: the question button's text follows the theme`, !/color:#06101a/.test(assistant) && assistant.includes("color:var(--on-button,#06101a)"));
}

// ---- controls: planted bugs must turn the matching rule red ----
check("control: pale text on a pale page is caught", allUnreadable(styles.v2.replace("--text: #3d2f3a", "--text: #c9b8c6")).length > 0);
check("control: dark text on the red button is caught", allUnreadable(styles.v2.replace("--button-end: #d61f3d; --on-button: #ffffff", "--button-end: #d61f3d; --on-button: #06101a")).length > 0);
check("control: a color a theme forgot to set is caught", unset(styles.v2.replace("--em: #ff5263; ", "")).length === 1);
check("control: a fixed blue in a page rule is caught", strayBlue(`${styles.v2}\n.x { box-shadow: 0 0 9px rgba(143,211,255,.2); }`).length === 1);
check("control: a swatch the site does not use is caught", swatchMissing([{ ...picked[0], swatches: ["#123456"] }]).length === 1);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll theme palette checks passed.");
process.exit(failures ? 1 : 0);
