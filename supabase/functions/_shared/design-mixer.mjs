// The design mixer (owner decision 2026-12-21): the building blocks that make client sites look different from each other. One list, used by the setup form and its live preview (src/lib),
// the planner (prepare-build-plan) and the builder (build-business-website), so they cannot drift. The template's own copy of the names is guarded by scripts/test-design-mixer.mjs.
// Pure functions, no network. An empty value ("") means "not chosen": a brief from the mixer form gets it mixed from the business name and trade (finishDesign); an older brief keeps the original look.

import { backgroundCss, normalizeRecipe } from "./site-background.mjs";

const option = (value, label, hint) => Object.freeze({ value, label, hint });
export const LOGO_SPOT_CHOICES = Object.freeze([
  option("header_panel", "Top bar and a big logo panel", "Small logo in the top bar, plus a large framed logo to the right of your headline."),
  option("header", "Top bar only", "A small, clean logo at the left of the top bar and nothing else."),
  option("behind", "Big and faded behind the headline", "Your logo large and softly faded behind your main headline."),
  option("centered", "Centered above the headline", "Your logo large and centered, with the headline right under it."),
  option("bar_center", "Middle of the top bar", "Your logo in the middle, with the menu on the left."),
  option("bar_right", "Right side of the top bar", "The menu first, your logo at the right end."),
  option("opening_left", "Big panel on the left", "A large framed logo to the left of your headline."),
  option("footer", "Bottom of every page", "Your name in the top bar and your logo in the footer."),
  option("badge", "Floating badge in the corner", "A small logo that stays in the bottom corner while people scroll."),
]);
export const DESIGN_FIELDS = Object.freeze({
  logo_size: { report: "Logo size", title: "How big should your logo be?", options: [option("small", "Small", ""), option("medium", "Medium", ""), option("large", "Large", "")] },
  opening: { report: "Page opening", title: "How should your home page open?", options: [
    option("split", "Side by side", "Headline on the left, a panel on the right."),
    option("centered", "Centered", "Everything in the middle, calm and balanced."),
    option("photo", "Full photo", "Your background photo fills the top. Without a photo it is a soft blend of your colors."),
    option("block", "Color block", "The headline sits on a bold block of your main color."),
    option("type", "Big words only", "A huge headline and nothing else in the way."),
  ] },
  services: { report: "Service layout", title: "How should your services look?", options: [
    option("cards", "Cards", "A row of neat boxes."),
    option("list", "Clean list", "One service per line, easy to scan."),
    option("tiles", "Photo tiles", "A picture area on top of each service. Uses your photos when a caption names the service."),
  ] },
  fonts: { report: "Font style", title: "Which lettering feels like you?", options: [
    option("crisp", "Clean and current", "Even, modern letters."),
    option("classic", "Classic and polished", "Elegant headlines, easy reading below."),
    option("friendly", "Friendly and round", "Soft, rounded letters."),
    option("strong", "Strong and tall", "Tall, bold headlines."),
    option("crafted", "Warm and crafted", "Headlines with a handmade feel."),
    option("sharp", "Sharp and techy", "Crisp, geometric letters."),
  ] },
  corners: { report: "Corner shape", title: "Corners and buttons", options: [option("sharp", "Sharp", "Straight edges."), option("soft", "Soft", "Slightly rounded."), option("round", "Round", "Very rounded, pill buttons.")] },
});
// Moving backgrounds (2026-12-24): a scene that moves gently behind the whole site, with the client's own logo as part of it (templates/business-v2/scenes). Never mixed in for someone: a site has one only
// when it was picked. A scene brings its own light or dark page and its own colors; an own brand color shows on the main buttons and inside the scene.
export const SCENE_CHOICES = Object.freeze([
  Object.freeze({ ...option("pool", "Pool water", "Your logo laid in tiles under clear, moving water. A great fit for pools, spas and cleaning."), mode: "light" }),
  Object.freeze({ ...option("coffee", "Coffee table", "Your logo as foam on a cup, with steam and morning light. A great fit for cafes, bakeries and food."), mode: "dark" }),
  Object.freeze({ ...option("trees", "Morning forest", "Wind brings in leaves that form your logo, and the day turns to dusk as people scroll. A great fit for tree care, landscaping and outdoor work."), mode: "dark" }),
  Object.freeze({ ...option("bubbles", "Soap bubbles", "Your logo floating inside a big bubble, with foam along the bottom. A great fit for cleaning, laundry, pet grooming and kids."), mode: "light" }),
  Object.freeze({ ...option("silk", "Soft silk", "Your logo in shining thread on satin that moves in slow folds. A great fit for nails, hair, bridal and boutiques."), mode: "light" }),
  Object.freeze({ ...option("blueprint", "Blueprint", "Your logo drafted on a builder's plan while a house draws itself around it. A great fit for contractors, roofers, plumbers and electricians."), mode: "dark" }),
  Object.freeze({ ...option("carpaint", "Polished car paint", "Your logo like a chrome badge on a waxed hood, with water beads and workshop lights. A great fit for detailing, car washes and repair shops."), mode: "dark" }),
  Object.freeze({ ...option("neon", "Neon night", "Your logo as a neon sign on a brick wall, with light rain and a wet street. A great fit for barbers, bars, tattoo studios and music."), mode: "dark" }),
  Object.freeze({ ...option("coals", "Glowing coals", "Your logo burning in a bed of embers, with small flames and sparks. A great fit for barbecue, pizza, grills and fireplaces."), mode: "dark" }),
]);
export const SCENE_REPORT_LABEL = "Moving background";
export const MIXER_REPORT_LABEL = "Design mixer";
export const SECTION_REPORT_LABEL = "Section order";
export const COLOR_REPORT_LABEL = "Brand colour";
export const SECTION_CHOICES = Object.freeze([
  Object.freeze({ value: "trust", label: "Your strengths" }), Object.freeze({ value: "services", label: "Services" }), Object.freeze({ value: "about", label: "About you" }),
  Object.freeze({ value: "links", label: "Links" }), Object.freeze({ value: "reviews", label: "Reviews" }),
]);
export const DEFAULT_SECTIONS = Object.freeze(SECTION_CHOICES.map((s) => s.value));
export const LOGO_SPOTS = Object.freeze(LOGO_SPOT_CHOICES.map((o) => o.value));
const FIELD_KEYS = Object.keys(DESIGN_FIELDS);

const flat = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");
const byLabel = (options, label) => options.find((o) => o.label.toLowerCase() === flat(label))?.value ?? "";
export const logoSpotFromLabel = (label) => byLabel(LOGO_SPOT_CHOICES, label);

export function normalizeBrandColor(value) {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/.exec(flat(value));
  if (!match) return "";
  return `#${match[1].length === 3 ? [...match[1]].map((c) => c + c).join("") : match[1]}`;
}
// Every section exactly once, in the asked order; anything unknown, missing or repeated means "not chosen" rather than a page with a hole in it.
export function normalizeSections(value) {
  return Array.isArray(value) && value.length === DEFAULT_SECTIONS.length && DEFAULT_SECTIONS.every((s) => value.includes(s)) ? [...value] : [];
}
export const EMPTY_DESIGN = Object.freeze({ logo_size: "", opening: "", services: "", fonts: "", corners: "", sections: Object.freeze([]), brand_color: "" });
const madeBackground = (source) => { const recipe = normalizeRecipe(source.recipe); return recipe ? { scene: "custom", recipe } : {}; };
const sceneMode = (design) => design.recipe?.mode ?? SCENE_CHOICES.find((o) => o.value === design.scene)?.mode ?? "";
export function normalizeDesign(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    ...Object.fromEntries(FIELD_KEYS.map((key) => [key, DESIGN_FIELDS[key].options.some((o) => o.value === source[key]) ? source[key] : ""])),
    sections: normalizeSections(source.sections), brand_color: normalizeBrandColor(source.brand_color),
    ...(SCENE_CHOICES.some((o) => o.value === source.scene) ? { scene: source.scene } : {}), // only there when picked, so every plan without one stays exactly as it was
    ...madeBackground(source), // a background made for this client only (site-background.mjs); it comes before a ready one
  };
}

// ---- the signed setup report: the first line says the brief came from the mixer form, then one line per real choice ----
export function designReportLines(design) {
  const d = normalizeDesign(design);
  return [
    `${MIXER_REPORT_LABEL}: Mix what I skipped`,
    ...FIELD_KEYS.filter((key) => d[key]).map((key) => `${DESIGN_FIELDS[key].report}: ${DESIGN_FIELDS[key].options.find((o) => o.value === d[key]).label}`),
    ...(d.sections.length ? [`${SECTION_REPORT_LABEL}: ${d.sections.map((s) => SECTION_CHOICES.find((c) => c.value === s).label).join(", ")}`] : []),
    ...(d.brand_color ? [`${COLOR_REPORT_LABEL}: ${d.brand_color}`] : []),
    ...(d.scene && !d.recipe ? [`${SCENE_REPORT_LABEL}: ${SCENE_CHOICES.find((o) => o.value === d.scene).label}`] : []),
  ];
}
export const DESIGN_REPORT_LABELS = Object.freeze([MIXER_REPORT_LABEL, ...FIELD_KEYS.map((key) => DESIGN_FIELDS[key].report), SECTION_REPORT_LABEL, COLOR_REPORT_LABEL, SCENE_REPORT_LABEL]);
export const isMixerReport = (read) => flat(read(MIXER_REPORT_LABEL)) !== "";
export function designFromReport(read) {
  return normalizeDesign({
    ...Object.fromEntries(FIELD_KEYS.map((key) => [key, byLabel(DESIGN_FIELDS[key].options, read(DESIGN_FIELDS[key].report))])),
    sections: String(read(SECTION_REPORT_LABEL) ?? "").split(",").map((label) => byLabel(SECTION_CHOICES, label)), brand_color: read(COLOR_REPORT_LABEL), scene: byLabel(SCENE_CHOICES, read(SCENE_REPORT_LABEL)),
  });
}

// ---- auto-mix: what the client skipped, chosen from the kind of business and its name. The same business always gets the same mix, so a rebuild never changes the look by itself. ----
// Whole words only, so "Lawn care" is not a law firm and "Carpet cleaning" is not a pet shop. A star means any ending ("clean*" is also "cleaning"); a plain word may end in "s".
const trade = (words) => new RegExp(`(?<![\\p{L}])(?:${words.split(" ").map((word) => (word.endsWith("*") ? `${word.slice(0, -1)}\\p{L}*` : `${word}s?`)).join("|").replaceAll("_", " ")})(?![\\p{L}])`, "iu");
const TRADES = [
  [trade("salon spa beaut* nail lash* eyelash* brow eyebrow* wedding florist* flower* boutique massage* yoga photograph* jewel* interior*"), { fonts: ["classic", "crafted", "friendly"], corners: ["soft", "round"], opening: ["centered", "split", "block"] }],
  [trade("restaurant cafe coffee* baker* food* cater* bar brew* pizza* kitchen*"), { fonts: ["crafted", "friendly", "strong", "classic"], corners: ["sharp", "soft", "round"], opening: ["type", "block", "centered", "split"] }],
  [trade("law lawyer attorney legal* paralegal* dental dentist* doctor medical clinic* account* tax taxes financ* insur* consult* real_estate realt*"), { fonts: ["classic", "crisp", "crafted"], corners: ["sharp", "soft"], opening: ["split", "centered", "block"] }],
  [trade("kid child* daycare pet dog* groom* vet veterinar* tutor* toy party parties"), { fonts: ["friendly", "crafted", "crisp"], corners: ["round", "soft"], opening: ["block", "centered", "split"] }],
  [trade("tree plumb* roof* electric* hvac heating construct* landscap* lawn clean* paint* contract* auto* mechanic* tow towing weld* fence fencing concrete* security moving mover repair* handyman*"), { fonts: ["strong", "crisp", "sharp"], corners: ["sharp", "soft"], opening: ["block", "split", "type"] }],
];
const ANY_TRADE = { fonts: ["crisp", "classic", "friendly", "strong", "crafted", "sharp"], corners: ["sharp", "soft", "round"], opening: ["split", "centered", "block", "type"] };
// "photo" is never picked for someone: it needs a picture of theirs to look right.
const SECTION_ORDERS = [["trust", "services", "about", "links", "reviews"], ["services", "trust", "about", "reviews", "links"], ["trust", "about", "services", "reviews", "links"], ["services", "reviews", "trust", "about", "links"], ["about", "services", "trust", "reviews", "links"]];
// Only spots that suit the opening: a side panel needs an opening that has one, and a logo above or behind the headline centers the page. "bar_right", "footer" and "badge" are never picked for someone.
const PANEL_OPENINGS = ["split", "block"];
const PANEL_SPOTS = ["header_panel", "opening_left"];
const spotsFor = (opening) => (PANEL_OPENINGS.includes(opening) ? ["header_panel", "opening_left", "header", "bar_center"] : ["centered", "behind", "header", "bar_center"]);

function seedNumber(text) {
  let h = 0x811c9dc5;
  for (const char of text) { h ^= char.codePointAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

// options: the look options read from the report (site-options.mjs). Only a brief from the mixer form is mixed; a choice the client made is never changed.
export function finishDesign(options, { businessName = "", businessType = "" } = {}) {
  const design = normalizeDesign(options.design);
  const scene = sceneMode(design);
  const colorMode = scene ? scene : options.color_mode === "recommend" && design.brand_color ? "light" : options.color_mode; // an own color left to us sits on a light page, where it looks most like itself
  const { mixer, ...rest } = options;
  if (!mixer) return { ...rest, color_mode: colorMode, design };
  const name = flat(businessName).replace(/\s+/g, " ") || flat(businessType);
  const pick = (list, salt) => list[seedNumber(`${salt}|${name}`) % list.length];
  const elegant = options.site_style === "signature"; // "Elegant and centered" stays elegant and centered
  const trade = TRADES.find(([words]) => words.test(businessType))?.[1] ?? ANY_TRADE;
  const placed = LOGO_SPOTS.includes(options.logo_spot) ? options.logo_spot : "";
  const openings = trade.opening.filter((o) => (PANEL_SPOTS.includes(placed) ? PANEL_OPENINGS.includes(o) : placed === "behind" ? o !== "block" : true)).filter((o) => !scene || o !== "block"); // the opening leaves room for the spot they chose; a solid block would hide a moving background
  const opening = design.opening || (elegant ? "centered" : pick(openings, "opening"));
  return {
    ...rest, color_mode: colorMode,
    logo_spot: placed || pick(elegant && opening === "centered" ? ["centered", "behind", "bar_center"] : spotsFor(opening), "logo"),
    design: {
      ...design,
      logo_size: design.logo_size || "medium",
      opening,
      services: design.services || pick(["cards", "list", "tiles"], "services"),
      fonts: design.fonts || pick(elegant ? ["classic", "crafted"] : trade.fonts, "fonts"),
      corners: design.corners || pick(elegant ? ["soft", "round"] : trade.corners, "corners"),
      sections: design.sections.length ? design.sections : [...pick(SECTION_ORDERS, "sections")],
    },
  };
}

// ---- the site ----
// What goes into site.config.js (design.*): only what is set, so an older site's config does not change.
export function designConfig(value) {
  const d = normalizeDesign(value);
  return {
    ...(d.logo_size ? { logoSize: d.logo_size } : {}), ...(d.opening ? { opening: d.opening } : {}), ...(d.services ? { services: d.services } : {}), ...(d.fonts ? { fonts: d.fonts } : {}),
    ...(d.corners ? { corners: d.corners } : {}), ...(d.sections.length ? { sections: d.sections } : {}), ...(d.brand_color ? { brandColor: d.brand_color } : {}),
    ...(d.scene ? { scene: d.scene } : {}), ...(d.recipe ? { recipe: d.recipe } : {}),
  };
}
// The files of the picked moving background. A site without one gets none of them.
export function sceneFilesFor(value) {
  const { scene } = normalizeDesign(value);
  return scene ? ["scene.css", "start.js", "engine.js", `${scene}.js`].map((file) => `scenes/${file}`) : [];
}
// The font files of each pair (templates/business-v2/fonts, all under the SIL Open Font License). Only the chosen pair is copied to a client's site.
export const FONT_FILES = Object.freeze({
  crisp: ["manrope.woff2"], classic: ["playfair-display.woff2", "source-sans-3.woff2"], friendly: ["fredoka.woff2", "nunito.woff2"],
  strong: ["oswald.woff2", "source-sans-3.woff2"], crafted: ["fraunces.woff2", "dm-sans.woff2"], sharp: ["space-grotesk.woff2", "dm-sans.woff2"],
});
export function fontFilesFor(value) {
  const { fonts } = normalizeDesign(value);
  return fonts ? [...FONT_FILES[fonts], "OFL.txt"].map((file) => `fonts/${file}`) : [];
}

// ---- own brand color -> a full palette, dark and light, that always stays readable ----
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
const blend = (a, b, share) => a.map((v, i) => v * (1 - share) + b[i] * share);
const luminance = (rgb) => { const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE = [255, 255, 255]; const BLACK = [0, 0, 0];

export function brandPalette(value) {
  const hex = normalizeBrandColor(value);
  if (!hex) return null;
  const color = toRgb(hex);
  // Text on the main button: white or near-black, whichever reads better; the second button color stays on the readable side.
  const white = contrast(color, WHITE); const ink = [12, 14, 18];
  const onButton = white >= 4.5 ? WHITE : contrast(color, ink) >= 4.5 ? ink : BLACK;
  const buttonEnd = blend(color, onButton === WHITE ? BLACK : WHITE, 0.12);
  const make = (light) => {
    const page = light ? WHITE : [10, 11, 14]; const far = light ? BLACK : WHITE;
    const bg = blend(page, color, light ? 0.03 : 0.08); const top = light ? blend(page, color, 0.07) : blend(page, color, 0.18); const deep = light ? blend(page, color, 0.08) : blend([4, 5, 7], color, 0.05);
    const surface = light ? WHITE : blend(page, color, 0.1);
    const paper = blend(page, color, light ? 0 : 0.08).map(Math.round);
    // The hardest place for text: the page color furthest from "paper", with a see-through panel on top.
    const hardest = [bg, top, deep, surface].flatMap((s) => [s, blend(s, far, 0.05)]).sort((a, b) => (light ? luminance(a) - luminance(b) : luminance(b) - luminance(a)))[0];
    const readable = (from, target) => { for (let share = 0; share <= 1; share += 0.02) { const c = toRgb(toHex(blend(from, far, share))); if (contrast(c, hardest) >= target) return toHex(c); } return toHex(far); };
    const gray = blend(blend(page, far, light ? 0.62 : 0.6), color, 0.12);
    const text = toHex(blend(far, color, light ? 0.12 : 0.03));
    const muted = readable(gray, 5.2); const strong = readable(gray, 8.5); const accent = readable(color, 4.8);
    return {
      "--bg": toHex(bg), "--bg-top": toHex(top), "--bg-deep": toHex(deep), "--text": text, "--muted": muted, "--accent": accent, "--accent-2": toHex(color), "--button-start": hex, "--button-end": toHex(buttonEnd), "--on-button": toHex(onButton),
      "--nav": strong, "--em": accent, "--meta": strong, "--surface": toHex(surface), "--text-soft": strong, "--faint": muted, "--foot": muted, "--ink": light ? "14,22,36" : "255,255,255", "--paper": paper.join(","), "--glow-a": color.join(","), "--glow-b": color.map((v) => Math.round((v + (light ? 60 : 200)) / 2)).join(","),
    };
  };
  return { dark: make(false), light: make(true) };
}
export function brandPaletteCss(value) {
  const palette = brandPalette(value);
  if (!palette) return "";
  const body = (vars) => Object.entries(vars).map(([name, v]) => `${name}:${v}`).join(";");
  return `:root[data-own-color][data-theme]{${body(palette.dark)}}:root[data-own-color][data-theme][data-mode="light"]{${body(palette.light)}}`;
}

// With a moving background the scene sets every color of the page (scenes/scene.css); an own brand color takes over the main buttons and one part of the picture. Same strength as the scene's own rules, and
// it stands after them in the page.
export function sceneColorCss(value) {
  const palette = brandPalette(value);
  if (!palette) return "";
  const { "--button-start": start, "--button-end": end, "--on-button": text } = palette.dark;
  return `:root:is(#scene,[data-scene]){--scene-tint:${start};--button-start:${start};--button-end:${end};--on-button:${text}}`;
}
// The moving background in a saved page: its name on <html>, its style sheet, its script, and on the home page the empty box the logo belongs in. A page without the usual places stays without a scene.
const SCENE_STYLE_ANCHOR = '    <link rel="stylesheet" href="./a11y.css" />\n';
const SCENE_SCRIPT_ANCHOR = '    <script type="module" src="./app.js"></script>\n';
const HERO_ANCHOR = '      <section class="hero section-shell">\n';
function applyScene(html, scene, pageId) {
  if (pageId === "plain") return html.replace(/<html lang="en"([^>]*)>/, (_all, rest) => `<html lang="en"${rest} data-scene="${scene}">`); // legal and location pages: the scene's colors, no moving picture (plain-pages.mjs adds the style sheet)
  const anchors = [SCENE_STYLE_ANCHOR, SCENE_SCRIPT_ANCHOR, ...(pageId === "home" ? [HERO_ANCHOR] : [])];
  if (anchors.some((anchor) => html.split(anchor).length !== 2)) return html;
  const out = html
    .replace(/<html lang="en"([^>]*)>/, (_all, rest) => `<html lang="en"${rest} data-scene="${scene}">`)
    .replace(SCENE_STYLE_ANCHOR, `${SCENE_STYLE_ANCHOR}    <link rel="stylesheet" href="./scenes/scene.css" />\n`)
    .replace(SCENE_SCRIPT_ANCHOR, `${SCENE_SCRIPT_ANCHOR}    <script type="module" src="./scenes/start.js"></script>\n`);
  return pageId === "home" ? out.replace(HERO_ANCHOR, `${HERO_ANCHOR}        <div class="scene-stage" id="scene-stage" aria-hidden="true"></div>\n`) : out;
}

const HOME_SECTION_IDS = Object.freeze({ trust: "trust-points", services: "services", about: "about", links: "creator-links", reviews: "reviews" });
// The home page's middle sections in the asked order, in the saved page itself (so it reads in that order for everyone, screen readers and search engines included). Any surprise in the page leaves it untouched.
export function orderSections(html, sections) {
  const order = normalizeSections(sections);
  if (!order.length || typeof html !== "string") return html;
  const blocks = {};
  for (const [name, id] of Object.entries(HOME_SECTION_IDS)) {
    const found = html.match(new RegExp(`^ {6}<section [^>]*\\bid="${id}"[^>]*>(?:</section>|[\\s\\S]*?\\n {6}</section>)\\n`, "gm"));
    if (found?.length !== 1) return html;
    blocks[name] = found[0];
  }
  let out = html;
  DEFAULT_SECTIONS.forEach((name, i) => { out = out.replace(blocks[name], () => `\u0000${i}\u0000`); });
  return DEFAULT_SECTIONS.reduce((page, _name, i) => page.replace(`\u0000${i}\u0000`, () => blocks[order[i]]), out);
}

// Everything of the mix that can be in the saved page before any script runs: the look names on <html>, the own-color palette and the section order. No choice: the page comes back as it was.
const BAR_SPOTS = { bar_center: "center", bar_right: "right" };
export function applyDesign(html, options, pageId) {
  if (typeof html !== "string") return html;
  const d = normalizeDesign(options?.design);
  const attributes = [["opening", d.opening], ["services", d.services], ["fonts", d.fonts], ["corners", d.corners], ["logo-size", d.logo_size], ["bar", BAR_SPOTS[options?.logo_spot] ?? ""], ["own-color", d.brand_color ? "on" : ""]].filter(([, v]) => v).map(([k, v]) => ` data-${k}="${v}"`).join("");
  const tag = /<html lang="en"([^>]*)>/;
  if (!tag.test(html)) return html;
  let out = attributes ? html.replace(tag, (_all, rest) => `<html lang="en"${rest}${attributes}>`) : html;
  if (d.scene) out = applyScene(out, d.scene, pageId);
  if (d.recipe) out = out.replace("</head>", () => `  <style id="own-background">${backgroundCss(d.recipe)}</style>\n  </head>`);
  if (d.brand_color) out = out.replace("</head>", () => `  <style id="own-color">${brandPaletteCss(d.brand_color)}${d.scene ? sceneColorCss(d.brand_color) : ""}</style>\n  </head>`);
  return pageId === "home" ? orderSections(out, d.sections) : out;
}
export function applyDesignToBase64(base64, options, pageId) {
  const text = new TextDecoder().decode(Uint8Array.from(atob(String(base64).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  const changed = applyDesign(text, options, pageId);
  if (changed === text) return base64;
  let out = "";
  for (const byte of new TextEncoder().encode(changed)) out += String.fromCharCode(byte);
  return btoa(out);
}
