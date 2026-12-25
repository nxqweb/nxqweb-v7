// A background made for one client only. A recipe is a short list of names and numbers; templates/business-v2/scenes/custom.js draws it, live, with the client's own logo inside.
// The AI designer may only choose from these names and ranges, so nothing it writes ever runs as code. Pure functions, no network. The names must match custom.js (scripts/test-site-background.mjs).
export const GROUND_NOTES = Object.freeze({
  flow: "liquid marble, slow smoke", ribbons: "wide folds of silk or brushed metal", hills: "layered hills, dunes or waves seen from the side", cells: "flagstones, stained glass, cracked earth",
  facets: "folded paper, low triangles", ripples: "rings in still water", beams: "rays of light or stage curtains from one corner", weave: "woven leather, basket, brickwork", contours: "map lines of a landscape",
  scales: "roof shingles, feathers, petals in rows", halftone: "print dots growing and shrinking", timber: "wood planks with grain", terrazzo: "stone chips in a polished floor", grid: "city blocks or tiles lighting up",
});
export const FINISH_NOTES = Object.freeze({ matte: "flat and calm", satin: "soft shine", metal: "strong shine", paper: "printed paper with grain", glass: "bright edges, wet look", velvet: "soft light at the edges" });
export const SHAPE_NOTES = Object.freeze({ none: "nothing floats", dot: "round dots", petal: "flower petals", leaf: "leaves", drop: "drops", star: "stars", hex: "hexagons", square: "paper squares", ring: "rings", heart: "hearts", paw: "paw prints", spark: "four-point sparkles", gear: "gears", strand: "thin strands, straw, hair" });
export const WAY_NOTES = Object.freeze({ fall: "falls slowly", rise: "rises slowly", drift: "drifts sideways", swirl: "turns around the page", still: "hangs in the air" });
export const LOGO_NOTES = Object.freeze({ pressed: "raised like a sign, lit from one side", tubes: "drawn as a glowing outline", window: "a cut-out that shows a second picture", tiles: "laid in small mosaic tiles", rings: "solid, with rings spreading out from its edge", pieces: "built from the floating shapes", frost: "solid with a slow gleam running over it" });
const NAMES = { ground: Object.keys(GROUND_NOTES), finish: Object.keys(FINISH_NOTES), shape: Object.keys(SHAPE_NOTES), way: Object.keys(WAY_NOTES), logo: Object.keys(LOGO_NOTES) };
export const RECIPE_NAMES = Object.freeze(NAMES);
export const RECIPE_RANGES = Object.freeze({ seed: [0, 99], angle: [-90, 90], size: [0.4, 2.5], speed: [0.2, 2], light: [0, 360], contrast: [0.4, 1.2], amount: [1, 7], big: [0.15, 0.9], many: [0.1, 1], pop: [0, 1], solid: [0.1, 1], soft: [0, 1], turn: [0, 1] });

// ---- colors: OKLCH (lightness, strength, hue), so "a bit darker" looks the same amount darker in every color ----
const lin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const HEX = /^#[0-9a-f]{6}$/;
const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("")}`;
const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
export function toOklab(hex) {
  const [r, g, b] = toRgb(hex).map(lin);
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function toOklch(hex) { const [L, a, b] = toOklab(hex); return [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360]; }
// The strongest version of this color that a screen can show.
export function fromOklch(L, C, H) {
  for (let c = C; ; c -= 0.005) {
    const [a, b] = [Math.max(0, c) * Math.cos(H * Math.PI / 180), Math.max(0, c) * Math.sin(H * Math.PI / 180)];
    const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c <= 0 || rgb.every((v) => v > -0.001 && v < 1.001)) return toHex(rgb.map((v) => gam(Math.max(0, v))));
  }
}
const luminance = (hex) => { const [r, g, b] = toRgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const mix = (a, b, share) => { const [x, y] = [toRgb(a), toRgb(b)]; return toHex(x.map((v, i) => v * (1 - share) + y[i] * share)); };

// Four colors, back to front: the ground's quiet, middle and lively color, and the logo's. Each one is moved to the lightness its place needs, so any four colors make a picture with depth.
const PLACES = { dark: [[0.15, 0.27, 0.1], [0.3, 0.46, 0.15], [0.52, 0.76, 0.17], [0.78, 0.94, 0.2]], light: [[0.9, 0.97, 0.05], [0.79, 0.89, 0.1], [0.62, 0.78, 0.15], [0.24, 0.42, 0.16]] };
function placeColors(colors, mode) {
  return PLACES[mode].map(([low, high, most], i) => { const [L, C, H] = toOklch(colors[i]); return fromOklch(Math.min(high, Math.max(low, L)), Math.min(most, C), H); });
}

const round = (value) => Math.round(value * 100) / 100;
// Anything from an AI or a saved plan is untrusted until it went through here. No usable ground or colors: no recipe at all (null), and the site has no moving background.
export function normalizeRecipe(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const colors = (Array.isArray(value.colors) ? value.colors : []).map((c) => String(c ?? "").trim().toLowerCase());
  if (!NAMES.ground.includes(value.ground) || colors.length !== 4 || !colors.every((c) => HEX.test(c))) return null;
  const mode = value.mode === "light" ? "light" : "dark";
  const plain = { finish: "satin", shape: "none", way: "drift", logo: "pressed" };
  const names = Object.fromEntries(Object.entries(plain).map(([key, fallback]) => [key, NAMES[key].includes(value[key]) ? value[key] : fallback]));
  if (names.logo === "pieces" && names.shape === "none") names.logo = "tiles"; // nothing to build it from
  const settings = { seed: 1, angle: 0, size: 1, speed: 1, light: 230, contrast: 0.9, amount: 3, big: 0.5, many: 0.6, pop: 0.5, solid: 0.7, soft: 0.2, turn: 0.5 };
  const numbers = Object.fromEntries(Object.entries(RECIPE_RANGES).map(([key, [low, high]]) => [key, typeof value[key] === "number" && Number.isFinite(value[key]) ? round(Math.min(high, Math.max(low, value[key]))) : settings[key]]));
  return { ground: value.ground, ...names, mode, colors: placeColors(colors, mode), ...numbers };
}

// ---- the page's own colors, worked out from the recipe so every word stays readable whatever moves behind it ----
export function backgroundColors(recipe) {
  const r = normalizeRecipe(recipe);
  if (!r) return null;
  const light = r.mode === "light"; const [c0, c1, c2, c3] = r.colors;
  const [, chroma, hue] = toOklch(c1); const [sparkL, sparkC, sparkH] = toOklch(c3); const soft = Math.min(chroma, 0.03);
  const paper = light ? fromOklch(0.982, soft * 0.4, hue) : fromOklch(0.17, soft, hue);
  const text = light ? fromOklch(0.24, soft, hue) : fromOklch(0.975, soft * 0.4, hue);
  const muted = light ? fromOklch(0.35, soft, hue) : fromOklch(0.89, soft * 0.6, hue);
  const accent = light ? fromOklch(Math.min(sparkL, 0.4), sparkC, sparkH) : fromOklch(Math.max(sparkL, 0.84), Math.min(sparkC, 0.13), sparkH);
  const dark = fromOklch(0.2, 0.02, sparkH); const onButton = contrast(c3, "#ffffff") >= 4.6 ? "#ffffff" : dark;
  // The glass the words sit on: only as thick as the hardest color behind it asks for.
  const behind = [c0, c1, c2, c3, mix(c3, "#ffffff", 0.5), light ? mix(c3, "#000000", 0.3) : "#ffffff"];
  let glass = 0.72;
  while (glass < 0.95 && behind.some((c) => [muted, accent].some((ink) => contrast(ink, mix(c, paper, glass)) < 4.7))) glass += 0.01;
  return { mode: r.mode, paper, text, muted, accent, button: c3, buttonEnd: mix(c3, c2, 0.14), onButton, glass: round(glass), behind, ground: [mix(c0, c1, 0.4), mix(c1, c0, 0.65)], page: light ? c0 : mix(c0, "#000000", 0.15), glow: [c2, c1] };
}
const triple = (hex) => toRgb(hex).map((v) => Math.round(v * 255)).join(",");
export function backgroundCss(recipe) {
  const c = backgroundColors(recipe);
  if (!c) return "";
  const light = c.mode === "light"; const ink = triple(c.text); const paper = triple(c.paper); const shine = light ? "255,255,255" : ink;
  const vars = {
    "--bg": c.page, "--bg-top": mix(c.page, c.paper, 0.4), "--bg-deep": mix(c.page, "#000000", light ? 0.05 : 0.3), "--ground-a": c.ground[0], "--ground-b": c.ground[1], "--text": c.text, "--muted": c.muted, "--accent": c.accent, "--accent-2": c.glow[0],
    "--nav": c.muted, "--em": c.accent, "--meta": c.muted, "--text-soft": c.muted, "--faint": c.muted, "--foot": c.muted, "--button-start": c.button, "--button-end": c.buttonEnd, "--on-button": c.onButton, "--surface": c.paper,
    "--ink": ink, "--paper": paper, "--glow-a": triple(c.glow[0]), "--glow-b": triple(c.glow[1]), "--scene-glass": `rgba(${paper},${c.glass})`, "--scene-solid": `rgba(${paper},.95)`, "--scene-edge": `rgba(${shine},${light ? 0.9 : 0.26})`,
    "--scene-shine": `rgba(${shine},${light ? 0.4 : 0.07})`, "--shadow": `rgba(${light ? ink : "0,0,0"},${light ? 0.18 : 0.42})`, "--line": `rgba(${ink},.2)`, "--panel": `rgba(${light ? "255,255,255" : ink},${light ? 0.4 : 0.06})`, "--tint": `rgba(${light ? "255,255,255" : ink},${light ? 0.45 : 0.07})`,
  };
  return `:root:is(#scene,[data-scene="custom"]){color-scheme:${c.mode};${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;
}

// ---- a recipe without an AI: the pretend designer, and what a site gets when the AI may not run. Same business, same try: same recipe. ----
export function seedNumber(text) {
  let h = 0x811c9dc5;
  for (const char of text) { h ^= char.codePointAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const KINDS = [
  [/\b(roof|sid(?:e|ing)|gutter)/i, { ground: ["scales", "facets", "hills"], shape: ["none", "drop", "square"] }],
  [/\b(tree|lawn|landscap|garden|farm|plant|nurser)/i, { ground: ["hills", "contours", "timber"], shape: ["leaf", "petal", "strand"] }],
  [/\b(pet|dog|cat|vet|groom)/i, { ground: ["hills", "terrazzo", "halftone", "ripples"], shape: ["paw", "heart", "dot"] }],
  [/\b(wood|carpent|floor|cabinet|furnitur|deck)/i, { ground: ["timber", "weave", "facets"], shape: ["none", "strand", "square"] }],
  [/\b(plumb|pool|wash|clean|laundr|water)/i, { ground: ["ripples", "ribbons", "flow", "terrazzo"], shape: ["drop", "dot", "ring", "spark"] }],
  [/\b(salon|spa|nail|beaut|hair|lash|wedding|florist|flower|jewel)/i, { ground: ["ribbons", "flow", "scales", "beams"], shape: ["petal", "spark", "strand", "none"] }],
  [/\b(auto|car|mechanic|machine|factory|weld|repair|electric)/i, { ground: ["grid", "beams", "ribbons", "cells"], shape: ["gear", "spark", "hex", "none"] }],
  [/\b(coffee|cafe|bak|food|restaurant|pizza|cater|kitchen|bar)/i, { ground: ["weave", "terrazzo", "timber", "beams", "flow"], shape: ["dot", "leaf", "ring", "none"] }],
  [/\b(law|account|tax|insur|consult|financ|real estate|bank)/i, { ground: ["contours", "facets", "grid", "ribbons"], shape: ["none", "square", "ring"] }],
];
export function recipeFor({ businessName = "", businessType = "" } = {}, attempt = 0) {
  const at = (salt) => seedNumber(`${salt}|${businessName.trim().toLowerCase()}|${attempt}`); const pick = (list, salt) => list[at(salt) % list.length]; const part = (salt, low, high) => round(low + (at(salt) % 1000) / 999 * (high - low));
  const kind = attempt < 6 ? KINDS.find(([words]) => words.test(businessType))?.[1] : null; // after a few tries that were too close to someone else, everything is allowed
  const mode = at("mode") % 5 < 2 ? "light" : "dark"; const hue = part("hue", 0, 359); const second = hue + pick([0, 18, -24, 40, 150, 180, -140], "second"); const calm = pick([0.03, 0.06, 0.1, 0.14], "calm");
  const light = mode === "light";
  return normalizeRecipe({
    ground: pick(kind?.ground ?? NAMES.ground, "ground"), finish: pick(NAMES.finish, "finish"), shape: pick(kind?.shape ?? NAMES.shape, "shape"), way: pick(NAMES.way, "way"), logo: pick(NAMES.logo, "logo"), mode,
    colors: light ? [fromOklch(0.94, calm * 0.3, hue), fromOklch(0.85, calm * 0.7, hue), fromOklch(0.7, calm, second), fromOklch(0.34, 0.13, second + 20)] : [fromOklch(0.2, calm * 0.6, hue), fromOklch(0.38, calm, hue), fromOklch(0.64, calm, second), fromOklch(0.86, 0.12, second + 30)],
    seed: part("seed", 0, 99), angle: part("angle", -40, 40), size: part("size", 0.6, 1.6), speed: part("speed", 0.6, 1.3), light: part("light", 180, 330), contrast: part("contrast", 0.75, 1.05), amount: part("amount", 1.6, 5),
    big: part("big", 0.3, 0.8), many: part("many", 0.3, 0.8), pop: part("pop", 0.2, 0.9), solid: part("solid", 0.45, 1), soft: part("soft", 0, 0.5), turn: part("turn", 0.1, 1),
  });
}
