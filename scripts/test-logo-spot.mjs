// Offline test for "where does my logo go" (owner request 2026-12-06). Chain: setup brief (src/lib/websiteBrief.ts) -> report line "Logo spot: ..." -> Edge helper
// (supabase/functions/_shared/site-options.mjs, plan.site_options.logo_spot) -> builder (design.logoSpot in site.config.js) -> template (templates/business-v2).
// The REAL renderLogo() runs against a tiny fake page. LOGO_SPOT_ROOT lets the control run point the test at a broken throwaway copy of the files.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { pathToFileURL } from "node:url";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const root = path.resolve(process.env.LOGO_SPOT_ROOT || ".");
// The code under test is imported from the same folder as the files that are read, so the control run really tests the broken copy.
const load = (p) => import(pathToFileURL(path.join(root, p)).href);
const { briefOptionLines, briefOptionsFromReport, logoSpotOptions, normalizeLogoSpot, parseDraft, redesignDescription, defaultBriefOptions, safeReportText } = await load("src/lib/websiteBrief.ts");
const { designReportLines } = await load("supabase/functions/_shared/design-mixer.mjs");
const { siteOptionsFromReport, normalizeSiteOptions, LOGO_SPOTS } = await load("supabase/functions/_shared/site-options.mjs");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const app = read("templates/business-v2/app.js");
const html = read("templates/business-v2/index.html");
const css = read("templates/business-v2/styles.css");
const builder = read("supabase/functions/build-business-website/index.ts");
const edge = read("supabase/functions/_shared/site-options.mjs");
const portal = read("src/pages/ClientPortal.tsx");
const picker = read("src/components/LogoSpotPicker.tsx");
const values = logoSpotOptions.map((o) => o.value).filter((v) => v !== "mix");
const ALL_SPOTS = "header_panel,header,behind,centered,bar_center,bar_right,opening_left,footer,badge";

// ---- brief -> report -> Edge helper
const readerFor = (lines) => { const map = new Map(lines.map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()])); return (label) => map.get(label) ?? ""; };
check("there are exactly nine spots, the first is the look every site had before, and the form starts on 'mix it for me'", values.join() === ALL_SPOTS && logoSpotOptions[0].value === "mix" && defaultBriefOptions.logoSpot === "mix");
check("the Edge helper knows exactly the brief's spots", LOGO_SPOTS.join() === values.join());
check("every spot written by the brief is read back by the Edge helper and by the brief itself", logoSpotOptions.filter((o) => o.value !== "mix").every((o) => siteOptionsFromReport(readerFor(briefOptionLines({ ...defaultBriefOptions, logoSpot: o.value }))).logo_spot === o.value && briefOptionsFromReport(readerFor(briefOptionLines({ ...defaultBriefOptions, logoSpot: o.value }))).logoSpot === o.value));
check("'mix it for me' writes no spot line and is only read as a mix when the brief came from the mixer form, so existing reports and sites do not change", siteOptionsFromReport(readerFor(designReportLines(null))).logo_spot === "mix" && briefOptionsFromReport(readerFor(designReportLines(null))).logoSpot === "mix" && briefOptionsFromReport(() => "").logoSpot === "header_panel" && !briefOptionLines({ ...defaultBriefOptions, logoSpot: "mix" }).some((l) => l.startsWith("Logo spot")) && !briefOptionLines({ ...defaultBriefOptions }).some((l) => l.startsWith("Logo spot")));
check("a report with no spot line, or a junk one, means the default", siteOptionsFromReport(() => "").logo_spot === "header_panel" && siteOptionsFromReport((l) => (l === "Logo spot" ? "tiny in the sky" : "")).logo_spot === "header_panel");
check("plan data is untrusted: only the nine spots pass through", normalizeSiteOptions({ logo_spot: "behind" }).logo_spot === "behind" && [null, "x", 5, { logo_spot: "<script>" }, { logo_spot: 3 }].every((v) => normalizeSiteOptions(v).logo_spot === "header_panel"));
check("free text cannot fake the spot line", safeReportText("Logo spot: Centered above the headline").startsWith("- "));
check("drafts keep a good spot and drop a bad one", parseDraft(JSON.stringify({ logoSpot: "centered" })).logoSpot === "centered" && parseDraft(JSON.stringify({ logoSpot: "elsewhere" })).logoSpot === "mix");
check("the redesign text lists the spot only when it was changed", /Logo spot/.test(redesignDescription({ whatToChange: "New look please", styleDirection: "", pagesNeeded: "", extra: "", options: { ...defaultBriefOptions, logoSpot: "behind" } })) && !/Logo spot/.test(redesignDescription({ whatToChange: "New look please", styleDirection: "", pagesNeeded: "", extra: "", options: { ...defaultBriefOptions } })));
check("normalizeLogoSpot never throws and defaults", normalizeLogoSpot(undefined) === "mix" && normalizeLogoSpot({}) === "mix" && normalizeLogoSpot("header") === "header");

// ---- builder and the Edge helper wiring
check("the builder writes design.logoSpot from the plan's site options", /logoSpot:\s*siteOptions\.logo_spot/.test(builder));
check("the Edge helper keeps logo_spot in the defaults and in the report reader", /logo_spot:\s*"header_panel"/.test(edge) && /logo_spot:\s*logoSpotFromLabel\(read\("Logo spot"\)\)/.test(edge));

// ---- the setup form
check("the setup form shows the picker, keeps it in the draft and writes it into the report", /<LogoSpotPicker onChange=\{setLogoSpot\} value=\{logoSpot\} \/>/.test(portal) && /background, logoSpot, siteStyle, scrollEffects, colourNotes,\n/.test(portal) && (portal.match(/colourNotes, logoSpot, siteStyle, scrollEffects \}\)/g) || []).length === 2 && /setLogoSpot\(savedOptions\.logoSpot/.test(portal));
check("the picker has one radio tile and one drawn example per spot, no pictures loaded", /logoSpotOptions\.map/.test(picker) && /type="radio"/.test(picker) && /data-testid="logo-spot"/.test(picker) && /logo-spot-\$\{spot\}/.test(picker) && ["header_panel", "behind", "centered", "opening_left", "footer", "badge"].every((v) => picker.includes(`"${v}"`)) && ["bar_center", "bar_right"].every((v) => read("src/styles/plan-forms.css").includes(`.logo-spot-${v} `)) && !/<img|src=/.test(picker));

// ---- template files
const spotsLine = (app.match(/const LOGO_SPOTS = \[([^\]]*)\]/) || [])[1] || "";
check("the template accepts exactly the same nine spots", spotsLine.replace(/['\s]/g, "") === values.join());
check("the page ships with the big extra logo hidden", /id="hero-logo-extra"[^>]*\shidden>/.test(html));
check("a hidden extra logo really disappears and both centred looks have rules", /\.hero-logo-extra\[hidden\]\s*\{\s*display:\s*none/.test(css) && /\.hero\[data-logo-spot="behind"\] \.hero-logo-extra\s*\{/.test(css) && /\.hero\[data-logo-spot="centered"\] \.hero-logo-extra\s*\{/.test(css) && /opacity:\s*\.16/.test(css));
check("the faded logo cannot be clicked or cover the headline", /\.hero\[data-logo-spot="behind"\] \.hero-logo-extra\s*\{[^}]*pointer-events:\s*none/.test(css) && /z-index:\s*1/.test(css));
check("the faded logo has no backing plate, just the logo", /\.hero\[data-logo-spot="behind"\] \.hero-logo-extra\s*\{[^}]*background:\s*none[^}]*box-shadow:\s*none/.test(css));
check("render() hands the chosen spot to renderLogo", /renderLogo\(business, brand, design\?\.logoSpot\)/.test(app));

// ---- the real renderLogo against a fake page
const top = app.match(/const LOGO_SRC = [^\n]+\n/)?.[0] ?? "";
const from = app.indexOf("function firstLetter(");
const endMarker = "  probe.src = logo.src;\n}";
const to = app.indexOf(endMarker);
const fnSource = from >= 0 && to > from ? app.slice(from, to + endMarker.length) : "";
check("renderLogo is in the template", Boolean(top) && Boolean(fnSource));

function scenario(spot, brand, dataset = {}) {
  const el = () => ({ hidden: true, src: "", dataset: {}, classList: { added: [], add(c) { this.added.push(c); } }, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } });
  const ids = ["brand-logo-plate", "hero-logo-plate", "brand-logo", "hero-logo", "hero-logo-extra", "hero-logo-extra-img", "brand-mark", "about-mark", "brand-name", "footer-logo-plate", "footer-logo", "logo-badge", "logo-badge-img"];
  const nodes = Object.fromEntries(ids.map((id) => [id, el()]));
  const hero = el();
  const visual = el();
  class FakeImage { set src(v) { this._src = v; if (typeof this.onload === "function") this.onload(); } get src() { return this._src; } }
  const ctx = {
    $: (id) => nodes[id] || null,
    text: () => {},
    Image: FakeImage,
    document: { documentElement: { dataset }, createElement: () => ({ getContext: () => { throw new Error("no canvas in the test"); } }), querySelector: (s) => (s === ".hero" ? hero : s === ".hero-visual" ? visual : null) },
  };
  vm.createContext(ctx);
  vm.runInContext(`${top}\nconst LOGO_SPOTS = ${JSON.stringify(values)};\n${fnSource.replace(/const LOGO_SPOTS = \[[^\]]*\];\n?/, "")}\nthis.renderLogo = renderLogo;`, ctx);
  ctx.renderLogo({ name: "Proof Test Plumbing" }, brand, spot);
  return { nodes, hero, visual };
}
const logo = { logo: { src: "./brand/logo.png", showName: true } };
const shown = (s) => ({ header: !s.nodes["brand-logo-plate"].hidden, panel: !s.nodes["hero-logo-plate"].hidden, extra: !s.nodes["hero-logo-extra"].hidden, spot: s.hero.attrs["data-logo-spot"] ?? null, side: s.hero.attrs["data-logo-side"] ?? null, footer: !s.nodes["footer-logo-plate"].hidden, badge: !s.nodes["logo-badge"].hidden, hasLogo: s.visual.classList.added.includes("has-logo") });
if (fnSource) {
  for (const junk of [undefined, null, "", "weird", 5, "header_panel"]) {
    const r = shown(scenario(junk, logo));
    check(`default look is unchanged for ${JSON.stringify(junk)}: top bar logo, big panel, cards hidden, no extra`, r.header && r.panel && !r.extra && r.spot === null && r.hasLogo);
  }
  const header = shown(scenario("header", logo));
  check("'top bar only': a small logo in the top bar and no big logo anywhere", header.header && !header.panel && !header.extra && header.spot === null && !header.hasLogo);
  const behind = shown(scenario("behind", logo));
  check("'behind the headline': the big faded logo is on, the framed panel is off, the hero is marked", behind.header && !behind.panel && behind.extra && behind.spot === "behind" && !behind.hasLogo);
  const centered = shown(scenario("centered", logo));
  check("'centered above the headline': the big logo is on, the framed panel is off, the hero is marked", centered.header && !centered.panel && centered.extra && centered.spot === "centered" && !centered.hasLogo);
  const bars = ["bar_center", "bar_right"].map((spot) => shown(scenario(spot, logo)));
  check("'middle' and 'right side of the top bar': one small logo in the top bar, nothing big", bars.every((r) => r.header && !r.panel && !r.extra && !r.footer && !r.badge && r.spot === null) && /bar_center: 'center', bar_right: 'right'/.test(app) && ["center", "right"].every((side) => read("templates/business-v2/design.css").includes(`:root[data-bar="${side}"] .brand {`)));
  const left = shown(scenario("opening_left", logo));
  check("'big panel on the left': the framed panel is on and the hero is told to put it on the left", left.header && left.panel && left.side === "left" && left.hasLogo && shown(scenario("header_panel", logo)).side === null);
  const footer = scenario("footer", logo);
  check("'bottom of every page': only the footer has the logo and the top bar keeps the letter mark", shown(footer).footer && !shown(footer).header && !shown(footer).panel && !shown(footer).badge && footer.nodes["footer-logo"].src === "./brand/logo.png" && footer.nodes["brand-logo"].src === "");
  const badge = shown(scenario("badge", logo));
  check("'floating badge': a small logo in the top bar and the badge", badge.header && badge.badge && !badge.panel && !badge.footer && !badge.extra);
  check("an opening without a side panel shows the big logo above the headline instead of nowhere", ["centered", "photo", "type"].every((opening) => ["header_panel", "opening_left"].every((spot) => { const r = shown(scenario(spot, logo, { opening })); return r.extra && !r.panel && r.spot === "centered"; })) && ["split", "block"].every((opening) => shown(scenario("header_panel", logo, { opening, style: "signature" })).panel) && shown(scenario("header_panel", logo, { style: "signature" })).spot === "centered");
  check("a faded logo never hides behind a solid color block: it goes on the panel", shown(scenario("behind", logo, { opening: "block" })).panel && !shown(scenario("behind", logo, { opening: "block" })).extra);
  check("the picture itself is only set where it is shown", scenario("behind", logo).nodes["hero-logo-extra-img"].src === "./brand/logo.png" && scenario("behind", logo).nodes["hero-logo"].src === "" && scenario("header", logo).nodes["hero-logo-extra-img"].src === "" && scenario("header", logo).nodes["hero-logo"].src === "");
  for (const spot of values) {
    const none = shown(scenario(spot, {}));
    const bad = shown(scenario(spot, { logo: { src: "https://evil.example/x.png" } }));
    check(`no logo uploaded, or an unsafe address (${spot}): nothing changes, the normal hero stays`, !none.header && !none.panel && !none.extra && !none.footer && !none.badge && !bad.footer && !bad.badge && none.spot === null && !none.hasLogo && !bad.header && !bad.panel && !bad.extra && bad.spot === null);
  }
}
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll logo spot checks passed (offline).");
