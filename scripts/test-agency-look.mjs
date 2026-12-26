// Offline test: the look of the agency's own pages (public site, sign-in, client portal, owner pages; see DESIGN.md).
// It stays separate from client stores and booking pages, readable in light and dark (WCAG AA), served only from this site, and every page stays reachable from the bar.
import fs from "node:fs";
import { ownerLinks } from "../src/lib/ownerLinks.ts";
import { circuitSize, circuitWires, pulseSpeed } from "../src/lib/circuitPulse.ts";
import { portalTabs } from "../src/lib/portalTabs.ts";
import { glassKind } from "../src/lib/theme.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");

const main = read("src/main.tsx");
const app = read("src/App.tsx");
const bar = read("src/components/PortalBar.tsx");
const tokens = read("src/styles/agency/tokens.css");
const portal = read("src/styles/agency/portal.css");
const publicCss = read("src/styles/agency/public.css");
const files = [...read("src/styles/agencyStyles.ts").matchAll(/import "\.\/(agency\/[\w-]+\.css)";/g)].map((m) => m[1]);
const all = files.map((f) => read(`src/styles/${f}`)).join("\n");

// One style set per page.
const clientSite = new RegExp(main.match(/const clientSite = \/(.+)\/\.test/)?.[1] ?? "$^");
check("stores and booking pages load their own styles, every other page the agency's, and never both", main.includes("const styles = clientSite ? storeStyles() : place ? place.then((found) => (found ? storeStyles() : ownStyles())) : ownStyles()") && (main.match(/\/styles\/(store|agency)Styles'/g) || []).length === 2 && /const ownStyles = \(\) => \{ startTheme\(\); return import\('\.\/styles\/agencyStyles'\) \}/.test(main) && !/import "\.\/styles\//.test(app));
check("the split is by address: /store/x, /store/x/checkout and /book/x are client sites; the agency's pages are not", ["/store/x", "/store/x/checkout", "/store/checkout", "/book/x"].every((p) => clientSite.test(p)) && ["/", "/plans", "/portal/login", "/client", "/client/commerce", "/owner/store-look", "/owner/commerce"].every((p) => !clientSite.test(p)));
check("a style file that cannot load still leaves a working page", /styles\.then\(start, start\)/.test(main));
check("every agency style file listed exists, and none is left out", files.length === 6 && fs.readdirSync("src/styles/agency").filter((f) => f.endsWith(".css")).every((f) => files.includes(`agency/${f}`)));

// Nothing is fetched from another company, and the font's license travels with it.
const remote = [...all.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]).filter((u) => !u.startsWith("data:") && !u.startsWith("../"));
check("no font or picture comes from another website", remote.length === 0 && !/@import/.test(all), remote.join(", "));
check("the font is small and its open license is in the repository", fs.statSync("src/assets/fonts/inter.woff2").size < 120000 && /SIL OPEN FONT LICENSE/i.test(read("src/assets/fonts/inter-OFL.txt")));

// Contrast, from the real token values.
const block = (start) => { const from = tokens.indexOf(start); return Object.fromEntries([...tokens.slice(from, tokens.indexOf("\n}", from)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])); };
const light = block(':root[data-ui="agency"] body {');
const dark = { ...light, ...block(':root[data-ui="agency"] body[data-nxq-theme="dark"] {') };
const rgb = (value) => value.startsWith("#") ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).concat(1) : value.match(/[\d.]+/g).map(Number);
const over = (top, under) => { const t = rgb(top); return `#${[0, 1, 2].map((i) => Math.round(t[i] * t[3] + rgb(under)[i] * (1 - t[3])).toString(16).padStart(2, "0")).join("")}`; };
const lum = (hex) => { const [r, g, b] = rgb(hex).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function weakPairs(t) {
  const surfaces = [["page", t.bg], ["card", t.card], ["inner card", t["card-2"]]];
  const pairs = [["button text", t["on-tint"], t.tint, 4.5], ["pressed button text", t["on-tint"], t["tint-press"], 4.5]];
  for (const [name, bg] of surfaces) {
    pairs.push([`text on ${name}`, t.ink, bg, 7], [`second text on ${name}`, t["ink-2"], bg, 4.5], [`hint on ${name}`, t["ink-3"], bg, 4.5], [`link on ${name}`, t.link, bg, 4.5], [`gray button on ${name}`, t.link, over(t.fill, bg), 4.5], [`field edge on ${name}`, over(t["field-line"], bg), bg, 3]);
    for (const tone of ["green", "orange", "red"]) pairs.push([`${tone} message on ${name}`, t[`${tone}-ink`], over(t[`${tone}-soft`], bg), 4.5]);
  }
  return pairs.filter(([, a, b, least]) => ratio(a, b) < least).map(([name, a, b]) => `${name} ${ratio(a, b).toFixed(2)}`);
}
check("light: text, links, buttons, messages and field edges are readable on every surface", weakPairs(light).length === 0, weakPairs(light).join(", "));
check("dark: the same", weakPairs(dark).length === 0, weakPairs(dark).join(", "));
check("PLANTED BUG caught: a pale gray for second text fails", weakPairs({ ...light, "ink-2": "#a0a0a5" }).length > 0);

// Glass: the silver circuit backdrop and clear panels on every agency page. Panels are see-through, so they are measured over the page and over the artwork at the strength used behind plain text.
const glassCss = read("src/styles/agency/glass.css");
const glassBlock = (start) => { const rules = glassCss.slice(glassCss.indexOf(start)); return Object.fromEntries([...rules.slice(0, rules.indexOf("\n}")).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])); };
const glassDark = { ...dark, ...glassBlock(':root[data-ui="agency"] body[data-nxq-glass] {') };
const glassLight = { ...light, ...glassDark, ...Object.fromEntries(Object.entries(light).filter(([name]) => /-soft$/.test(name))), ...glassBlock(':root[data-ui="agency"] body[data-nxq-glass="work"][data-nxq-theme="light"] {') };
const onArt = (t, behind) => { const card = over(t.card, behind); return { ...t, bg: behind, card, "card-2": over(t["card-2"], card) }; };
const glassWeak = (t, grounds) => grounds.flatMap((g) => weakPairs(onArt(t, g)).map((w) => `${g}: ${w}`));
check("glass, dark: words, links, buttons and messages are readable on black and over the softened artwork", glassWeak(glassDark, ["#0a0b0e", "#43454a"]).length === 0, glassWeak(glassDark, ["#0a0b0e", "#43454a"]).join(", "));
check("glass, light version: the same", glassWeak(glassLight, ["#fbfcfd", "#e4e7ec"]).length === 0, glassWeak(glassLight, ["#fbfcfd", "#e4e7ec"]).join(", "));
const themeCode = read("src/lib/theme.ts");
const switchedOn = /const agencyLook = "glass"/.test(themeCode);
check("public pages and sign-in are the always-dark front door, the portal and owner pages the work look, and client stores and booking pages keep the client's own look", ["/", "/plans", "/portal/login", "/privacy", "/clients-we-love"].every((p) => glassKind(p) === (switchedOn ? "door" : null)) && ["/client", "/client/settings", "/owner", "/owner/billing"].every((p) => glassKind(p) === (switchedOn ? "work" : null)) && ["/store/x", "/store/x/checkout", "/book/x"].every((p) => glassKind(p) === null) && /return glassKind\(path\) !== null;/.test(app));
check("one word switches every page back to plain cards", /const agencyLook = "(?:glass|plain)" as "glass" \| "plain";/.test(themeCode) && glassCss.split("\n").filter((l) => /^body/.test(l)).every((l) => /data-nxq-glass|px-bg/.test(l)));
check("the backdrop holds still for less motion, panels turn solid for less transparency, and the backdrop never catches a tap", /prefers-reduced-motion: reduce\) \{[^\n]*\.px-art \{ transform: translate\(-50%, -50%\)/.test(glassCss) && /prefers-reduced-transparency: reduce/.test(glassCss) && /\.px-bg \{[^}]*pointer-events: none/.test(glassCss));

// Found 2026-12-24: the backdrop and the story card on the home page shared one class name, and the backdrop's position pushed the card's words out of the card.
const backdropClasses = [...read("src/components/PremiumBackdrop.tsx").matchAll(/className="([\w-]+)"/g)].map((m) => m[1]);
const pageCode = [...fs.readdirSync("src/pages").map((f) => `src/pages/${f}`), ...fs.readdirSync("src/components").map((f) => `src/components/${f}`)].filter((f) => f.endsWith(".tsx") && !f.endsWith("/PremiumBackdrop.tsx")).map(read).join("\n");
const shared = backdropClasses.filter((name) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(pageCode));
check("the backdrop's class names are used by nothing else, so its placement cannot move a page's own parts", backdropClasses.length >= 5 && shared.length === 0, shared.join(", "));

// The light along the wires.
const backdropCode = read("src/components/PremiumBackdrop.tsx");
const pulseCode = read("src/lib/circuitPulse.ts");
check("the light rests when the page has scrolled on, the tab is hidden, the device asks for less motion or cannot keep up", backdropCode.includes("const run = !past && !tooSlow && !document.hidden && !lessMotion.matches;") && ['addEventListener("visibilitychange", decide)', 'lessMotion.addEventListener("change", decide)', "tooSlow = true"].every((part) => backdropCode.includes(part)) && /if \(now - last < 31\) return;/.test(pulseCode));
check("every wire lies inside the picture, and every pulse reaches its end before the next one starts", circuitWires.length === 28 && circuitWires.every((w) => w.total / pulseSpeed < w.every && w.points.every(([x, y]) => x >= 0 && x <= circuitSize.width && y >= 0 && y <= circuitSize.height)), circuitWires.filter((w) => w.total / pulseSpeed >= w.every).map((w) => `${w.points[0]} ${(w.total / pulseSpeed).toFixed(1)}s of ${w.every}s`).join(", "));
const toLogo = circuitWires.filter((w) => w.toFrame).map((w) => w.points.at(-1));
check("the wires that light up the logo really end at the frame around it", toLogo.length >= 16 && toLogo.every(([x, y]) => Math.hypot(x - 767, y - 417) < 250), toLogo.filter(([x, y]) => Math.hypot(x - 767, y - 417) >= 250).join(" / "));
check("the logo is its own layer on the artwork, so a new logo does not need a new picture", /<div className="px-art-logo"><BrandLogo version="platinum" \/><\/div>/.test(backdropCode) && fs.statSync("src/assets/circuit.webp").size < 80000);

check("home: the logo stands free, the opening pane starts below its frame", /\.px-hero \{ padding-block: calc\(var\(--logo-top\) \+ \.234 \* var\(--logo-w\) \+ \d+px - 74px\)/.test(glassCss) && /\.px-art \{ top: calc\(var\(--logo-top\) - \.1543 \* var\(--logo-w\)\); width: var\(--logo-w\)/.test(glassCss));

// The company's mark is one shape everywhere.
const markShapes = ["M40 69L71 69L77 75L77 153L40 110ZM160 69L129 69L123 75L123 153L160 110Z", "M40 30L160 30L160 64L126 64L118 72L118 159L100 180L82 159L82 72L74 64L40 64Z"];
check("the logo in the bars and the tab icon are the same shape, and every bar uses it", markShapes.every((shape) => read("src/components/BrandLogo.tsx").includes(shape) && read("public/favicon.svg").includes(shape)) && ["src/pages/PublicHome.tsx", "src/pages/PublicPlans.tsx", "src/pages/PublicExamples.tsx", "src/components/PortalBar.tsx"].every((f) => read(f).includes("<BrandLogo />")));
check("phones get a real app icon", read("index.html").includes('rel="apple-touch-icon" href="/app-icon.png"') && fs.statSync("public/app-icon.png").size < 60000);

// Getting around.
const routed = (href) => app.includes(`path === "${href}"`);
check("every link in the owner's page list is a real page, listed once", ownerLinks.every((l) => routed(l.href)) && new Set(ownerLinks.map((l) => l.href)).size === ownerLinks.length, ownerLinks.filter((l) => !routed(l.href)).map((l) => l.href).join(", "));
const ownerPages = [...app.matchAll(/path === "(\/owner[^"]*)"/g)].map((m) => m[1]).filter((p) => p !== "/owner/login");
const missing = ownerPages.filter((p) => !ownerLinks.some((l) => l.href === p));
check("every owner page is in that list, so none can only be reached by typing its address", missing.length === 0, missing.join(", "));
const tabs = [...[...bar.matchAll(/href: "(\/(?:client|owner)[^"]*)", label/g)].map((m) => m[1]), ...portalTabs.flatMap((tab) => [tab.href, ...tab.pages.map((page) => page.href)])];
check("every tab in the bar goes to a real page", tabs.length >= 8 && tabs.every(routed), tabs.filter((t) => !routed(t)).join(", "));
check("Guide me and Report a problem sit in the bar, not on top of the page", ["ReportProblem", "GuideMe"].every((c) => read(`src/components/${c}.tsx`).includes('getElementById("portal-bar-actions")')) && bar.includes('id="portal-bar-actions"'));

// Phones, keyboards and people who prefer less motion.
check("tabs and buttons are at least 44px tall", /\.portal-tab \{[^}]*min-height: 44px/.test(portal) && /\.icon-btn, [^{]*\{\s*min-height: 44px/.test(portal));
check("the phone tab bar leaves room for the home indicator and never hides the end of a page", /body:has\(\.portal-tabs\) \{ padding-bottom: calc\(\d+px \+ env\(safe-area-inset-bottom\)\)/.test(portal));
check("focus is always visible, and motion stops when the device asks for less", /:focus-visible \{ outline: 3px solid var\(--tint\)/.test(portal) && /prefers-reduced-motion: reduce/.test(portal));
check("colors come from the tokens: no page color is written out in the public or portal files, except on the fixed icon tiles", (() => { const allowed = /background: (?:#(?:1f9d43|d67500|1d8ba1|d6242c)|linear-gradient)|color: #f0d68a/; return portal.split("\n").filter((l) => /color: #(?!fff\b|06310f)[0-9a-f]{3,8}/.test(l) && !allowed.test(l)).length === 0; })());
check("the public pages have a phone layout", /@media \(max-width: [67]\d\dpx\)/.test(publicCss));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll agency look checks passed (offline).");
process.exit(failures ? 1 : 0);
