// Moving backgrounds for client sites (2026-12-24), offline: the pick travels from the setup form to the plan, the settings and the saved pages; a site without one is untouched, byte for byte;
// only the picked scene's files are copied; and any logo becomes a shape, or is turned down so the page can use the first letter. The look itself is checked in a real browser: scripts/manual/site-scenes-e2e.mjs.
import fs from "node:fs";
import * as mixer from "../supabase/functions/_shared/design-mixer.mjs";
import { normalizeSiteOptions, siteOptionsFromReport } from "../supabase/functions/_shared/site-options.mjs";
import { dressPlainPage } from "../supabase/functions/_shared/plain-pages.mjs";
import { parseDraft, RESERVED_REPORT_LABELS } from "../src/lib/websiteBrief.ts";
import { logoDistance, outsideOnly, shapeFromPixels, tintFrom } from "../templates/business-v2/scenes/engine.js";

const { applyDesign, designConfig, designFromReport, designReportLines, EMPTY_DESIGN, finishDesign, normalizeDesign, SCENE_CHOICES, SCENE_REPORT_LABEL, sceneColorCss, sceneFilesFor } = mixer;
let failures = 0;
const check = (name, ok, extra = "") => { if (!ok) failures += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${extra}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => fs.readFileSync(file, "utf8");
const dir = "templates/business-v2";
const names = SCENE_CHOICES.map((o) => o.value);
const readerFor = (lines) => (label) => lines.find((l) => l.toLowerCase().startsWith(`${label.toLowerCase()}: `))?.slice(label.length + 2) ?? "";
const pages = { home: read(`${dir}/index.html`), services: read(`${dir}/services.html`), about: read(`${dir}/about.html`), contact: read(`${dir}/contact.html`) };
const css = read(`${dir}/scenes/scene.css`); const start = read(`${dir}/scenes/start.js`);
const plan = (scene, extra = {}, who = { businessName: "Rivera", businessType: "Plumbing" }) => finishDesign(siteOptionsFromReport(readerFor([...designReportLines({ ...EMPTY_DESIGN, ...extra, ...(scene ? { scene } : {}) }), "Website colour mode: Both (visitors can switch)"])), who);

// ---- a site without a moving background
check("nobody gets a moving background by itself: 300 mixed businesses, none has one", Array.from({ length: 300 }, (_, i) => finishDesign({ design: {}, mixer: true, logo_spot: "mix", color_mode: "recommend", site_style: "modern" }, { businessName: `Shop ${i}`, businessType: ["Pool service", "Coffee shop", "Tree service"][i % 3] })).every((o) => !("scene" in o.design)));
check("without one nothing new is written anywhere: plan, report, settings, files, pages", !("scene" in normalizeDesign(null)) && !("scene" in EMPTY_DESIGN) && !designReportLines(EMPTY_DESIGN).some((l) => l.includes(SCENE_REPORT_LABEL)) && !("scene" in designConfig(plan("").design)) && sceneFilesFor(plan("").design).length === 0 && Object.entries(pages).every(([id, html]) => !/scene/.test(applyDesign(html, plan(""), id)) && applyDesign(html, { design: {} }, id) === html));
check("anything that is not on the list is no scene", ["volcano", "../pool", "<script>", 5, null, ["pool"], { value: "pool" }].every((scene) => !("scene" in normalizeDesign({ scene })) && sceneFilesFor({ scene }).length === 0));
check("the template's own pages do not mention scenes", ["app.js", "styles.css", "design.css", "index.html", "services.html", "about.html", "contact.html"].every((f) => !/scene/i.test(read(`${dir}/${f}`))));

// ---- the pick travels
check("the pick survives the report, the plan and the draft", names.every((scene) => same(designFromReport(readerFor(designReportLines({ scene }))), normalizeDesign({ scene })) && normalizeSiteOptions(plan(scene)).design.scene === scene && parseDraft(JSON.stringify({ design: { scene } })).design.scene === scene && designConfig({ scene }).scene === scene));
check("its line in the report is reserved, so free text cannot fake it", RESERVED_REPORT_LABELS.includes(SCENE_REPORT_LABEL));
check("a scene decides light or dark, and leaves the visitor no switch that would clash with it", SCENE_CHOICES.every(({ value, mode }) => plan(value).color_mode === mode && ["light", "dark"].includes(mode) && new RegExp(`data-scene="${value}"\\]\\) \\{\\s*color-scheme: ${mode};`).test(css)));
check("a mixed opening never hides the picture behind a solid block, and a block the client picked stays", Array.from({ length: 200 }, (_, i) => plan("trees", {}, { businessName: `Yard ${i}`, businessType: "Tree service" }).design.opening).every((o) => o && o !== "block") && plan("trees", { opening: "block" }).design.opening === "block");

// ---- the files
const files = (scene) => sceneFilesFor({ scene });
check("a site gets the shared files and its own scene, and no other scene", names.every((scene) => same(files(scene), ["scenes/scene.css", "scenes/start.js", "scenes/engine.js", `scenes/${scene}.js`]) && files(scene).every((f) => fs.existsSync(`${dir}/${f}`))));
check("every scene file is on the list, and the page's script knows the same names", same(fs.readdirSync(`${dir}/scenes`).filter((f) => f !== "custom.js").sort(), [...new Set(names.flatMap(files))].map((f) => f.slice(7)).sort()) && same(JSON.parse(/SCENES = (\[[^\]]*\])/.exec(start)[1].replaceAll("'", '"')), [...names, "custom"])); // custom = put together for one client, tested in test-site-background.mjs
check("the builder copies them with the site's other files", read("supabase/functions/build-business-website/index.ts").includes("...fontFilesFor(pageOptions.design), ...sceneFilesFor(pageOptions.design)"));
check("the scenes load nothing from anywhere else and write no HTML", fs.readdirSync(`${dir}/scenes`).every((f) => !/https?:\/\/|fetch\(|XMLHttp|WebSocket|innerHTML|insertAdjacent|\beval\(|@import|url\(/.test(read(`${dir}/scenes/${f}`))));
const modules = Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await import(`../${dir}/scenes/${n}.js`)).scene])));
check("every scene draws, uses the logo and follows the client's own color", names.every((n) => modules[n].main.includes("void main") && /uTint/.test(JSON.stringify(modules[n])) && (/logo\(/.test(modules[n].main) || modules[n].leafVertex || modules[n].layers?.length === 2)));

// ---- the saved pages
const built = (scene, id, extra) => applyDesign(pages[id], plan(scene, extra), id);
const count = (text, part) => text.split(part).length - 1;
check("every page gets the name, the style sheet and the script once; the home page also gets the logo's place", names.every((n) => Object.keys(pages).every((id) => { const h = built(n, id); return new RegExp(`<html lang="en"[^>]* data-scene="${n}">`).test(h) && count(h, "./scenes/scene.css") === 1 && count(h, "./scenes/start.js") === 1 && h.indexOf("scene.css") > h.indexOf("a11y.css") && h.indexOf("start.js") > h.indexOf("./app.js") && count(h, 'id="scene-stage"') === (id === "home" ? 1 : 0); })));
check("the rest of the page is the template, untouched", names.every((n) => { const strip = (h) => h.replace(/<html[^>]*>/, "").replace(/.*scenes\/(?:scene\.css|start\.js).*\n/g, "").replace(/.*id="scene-stage".*\n/, ""); return strip(built(n, "services")) === strip(pages.services) && strip(built(n, "home", { sections: ["trust", "services", "about", "links", "reviews"] })) === strip(pages.home); }));
check("a page without the usual places stays a normal page, never half a scene", ["./a11y.css", "./app.js", 'class="hero section-shell"'].every((gone) => !/scene/.test(applyDesign(pages.home.replace(gone, "x"), plan("pool"), "home"))));
check("an own brand color comes after the scene's colors and takes over the main button", (() => { const h = built("pool", "home", { brand_color: "#c2186b" }); return h.indexOf("--scene-tint:#c2186b") > h.indexOf("scene.css") && sceneColorCss("nope") === "" && !built("pool", "home").includes("--scene-tint"); })());
const legal = (scene) => dressPlainPage(read(`${dir}/privacy.html`), { businessName: "Rivera", options: normalizeSiteOptions(plan(scene)), multiPage: true });
check("legal pages wear the scene's colors without the moving picture", names.every((n) => { const h = legal(n); return h.includes(`data-scene="${n}"`) && count(h, 'href="/scenes/scene.css"') === 1 && h.indexOf("/scenes/scene.css") > h.indexOf('"/pages.css"') && !h.includes("start.js"); }) && !/scene/.test(legal("")));

// ---- the style sheet
const flatCss = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes [^{]+\{[^}]*\{[^}]*\}\s*\}/g, "");
const selectors = [...flatCss.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)].map((m) => m[1].trim());
check(`every style rule needs a scene (${selectors.length} rules)`, selectors.length > 40 && selectors.every((s) => /^:root:is\(#scene, \[data-scene/.test(s) || /^\.scene-/.test(s)), selectors.find((s) => !/^:root:is\(#scene, \[data-scene/.test(s) && !/^\.scene-/.test(s)));
const tileEdges = (sheet) => !/data-scene\]\) \.service-card h3 \{[^}]*\bmargin(?:-inline(?:-start)?|-left)?:/.test(sheet);
check("picture tiles keep the space beside their heading on a moving background", tileEdges(css) && !tileEdges(css.replace(".service-card h3 { margin-block: 22px 10px;", ".service-card h3 { margin: 22px 0 10px;")));
const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const x = parseInt(hex.slice(i, i + 2), 16) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
const colors = (n) => Object.fromEntries([...new RegExp(`data-scene="${n}"\\]\\) \\{([^}]*)\\}`).exec(css)[1].matchAll(/(--[a-z0-9-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
check("on the plain pages every text color reads well on every page color, and so do the buttons", names.every((n) => { const c = colors(n); return ["--text", "--muted", "--accent", "--nav", "--em", "--meta", "--text-soft", "--faint", "--foot"].every((t) => ["--bg", "--bg-top", "--bg-deep", "--surface"].every((b) => contrast(c[t], c[b]) >= 4.5)) && ["--button-start", "--button-end"].every((b) => contrast(c["--on-button"], c[b]) >= 4.5); }));
check("control: that contrast check notices gray on gray", contrast("#777777", "#999999") < 4.5);

// ---- any logo becomes a shape
const S = 100;
const picture = (paint, w = S, h = S) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) d.set(paint(x, y), (y * w + x) * 4); return shapeFromPixels(d, w, h); };
const none = [0, 0, 0, 0]; const inside = (x, y, r = 30, cx = 50, cy = 50) => Math.hypot(x - cx, y - cy) < r;
const at = (shape, x, y, w = S) => shape.cover[y * w + x];
const seeThrough = picture((x, y) => (inside(x, y) ? [200, 20, 40, 255] : none));
check("a see-through logo: its own outline", seeThrough && at(seeThrough, 50, 50) === 1 && at(seeThrough, 5, 5) === 0 && seeThrough.tones < 0.01 && Math.abs(seeThrough.box.width - 59) <= 1);
const onWhite = picture((x, y) => (inside(x, y) ? [20, 60, 140, 255] : [255, 255, 255, 255]));
check("a logo on a white box: the box is dropped", onWhite && at(onWhite, 50, 50) === 1 && at(onWhite, 5, 5) === 0);
const onBlack = picture((x, y) => (inside(x, y) ? [250, 240, 200, 255] : [5, 5, 5, 255]));
check("a pale logo on a black box works too", onBlack && at(onBlack, 50, 50) === 1 && at(onBlack, 5, 5) === 0);
const twoColors = picture((x, y) => (inside(x, y, 14) ? [255, 210, 60, 255] : inside(x, y, 40) ? [30, 60, 140, 255] : none));
check("a two-color logo keeps its inside", twoColors && twoColors.second[50 * S + 50] === 1 && twoColors.second[50 * S + 15] === 0 && twoColors.tones > 0.05);
check("a filled badge with a drawing in it is kept, a plain filled box is not", picture((x, y) => (inside(x, y, 20) ? [255, 255, 255, 255] : x < 5 || y < 5 || x > 94 || y > 94 ? none : [20, 90, 60, 255])) !== null && picture((x, y) => (x < 5 || y < 5 || x > 94 || y > 94 ? none : [20, 90, 60, 255])) === null);
check("a photo, an empty picture, a speck and a very wide name are turned down, so the first letter is used", [
  picture((x, y) => [x * 2.5, y * 2.5, 255 - x * 2, 255]), picture(() => none), picture(() => [255, 255, 255, 255]), picture((x, y) => (inside(x, y, 3) ? [0, 0, 0, 255] : none)),
  picture((x, y) => (y > 30 && y < 60 && x > 5 && x < 295 ? [0, 0, 0, 255] : none), 300, 90),
].every((s) => s === null));
check("the client's color is darkened until a pale logo stands out on it, and no color means the scene's own", ["#ffff00", "#ffffff", "#f7d038", "#1f7a4d", "#000000"].every((c) => { const [r, g, b, on] = tintFrom(c); return on === 1 && 0.2126 * r ** 2.2 + 0.7152 * g ** 2.2 + 0.0722 * b ** 2.2 <= 0.161; }) && ["", "red", null].every((c) => same(tintFrom(c), [0, 0, 0, 0])));

// ---- the outline some scenes draw (neon tubes, the drafted plan, the badge on the hood)
const mark = (paint) => { const data = new Uint8ClampedArray(512 * 512 * 4); for (let y = 0; y < 512; y += 1) for (let x = 0; x < 512; x += 1) data.set([paint(x / 256 - 1, y / 256 - 1) ? 255 : 0, 0, 0, 255], (y * 512 + x) * 4); return { picture: { data }, tones: 0 }; };
const reads = ({ size, far }, x, y, room = 1) => { const [X, Y] = [x, y].map((v) => Math.round((v / room + 1) / 2 * size - 0.5)); return far[Y * size + X]; };
const near = (a, b) => Math.abs(a - b) < 0.015;
const disc = mark((x, y) => Math.hypot(x, y) < 0.5); const donut = mark((x, y) => { const d = Math.hypot(x, y); return d < 0.7 && d > 0.35; });
check("the distance to a logo's edge is right inside, outside and past its square", [1, 1.4].every((room) => { const d = logoDistance(disc, 0, room); return near(reads(d, 0, 0, room), 0.5) && near(reads(d, 0.25, 0, room), 0.25) && near(reads(d, 0, -0.8, room), -0.3) && near(reads(d, 0.6, 0.6, room), 0.5 - Math.hypot(0.6, 0.6)); }) && near(reads(logoDistance(disc, 0, 1.4), 1.3, 0, 1.4), -0.8));
check("an empty or full picture still gives plain numbers", [() => false, () => true].every((paint) => logoDistance(mark(paint)).far.every(Number.isFinite)));
check("a line drawn around a ring stays outside it, never in its hole", (() => { const d = logoDistance(donut, 0, 1.4); const o = outsideOnly(d, 0.11); return reads(d, 0, 0, 1.4) < -0.3 && reads(o, 0, 0, 1.4) >= -0.1101 && near(reads(o, 0.95, 0, 1.4), -0.25) && near(reads(o, 0.5, 0, 1.4), 0.15); })());

// ---- the form and its preview
const picker = read("src/components/DesignMixer.tsx"); const preview = read("src/lib/previewScene.ts");
check("the form offers every scene with a picture of it, and the preview uses the client site's own files", picker.includes("SCENE_CHOICES].map(") && names.every((n) => picker.includes(`${n}: ${n}Picture`) && fs.statSync(`src/assets/scenes/${n}.webp`).size < 32000 && preview.includes(`scenes/{${[...names, "custom"].join(",")}}.js`)) && preview.includes('import("../../templates/business-v2/scenes/engine.js")'));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll moving background checks passed.");
process.exit(failures ? 1 : 0);
