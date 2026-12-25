// Backgrounds made for one client (2026-12-25), offline: the names the designer may use are the names the drawing code knows; anything else is dropped or pulled back into range; every word stays readable whatever
// moves behind it; and hundreds of businesses get pictures of their own. The look itself is checked in a real browser: scripts/manual/ai-designer-samples.mjs.
import fs from "node:fs";
import * as bg from "../supabase/functions/_shared/site-background.mjs";
import { BACKGROUND_NEEDS, backgroundDistance } from "../supabase/functions/_shared/design-check.mjs";
import * as drawing from "../templates/business-v2/scenes/custom.js";

let failures = 0;
const check = (name, ok, extra = "") => { if (!ok) failures += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${extra}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const source = fs.readFileSync("templates/business-v2/scenes/custom.js", "utf8");
const colors = ["#101820", "#30506a", "#7fb0c8", "#ffd27a"];
const plain = { ground: "flow", colors };

// ---- the names
for (const [key, list] of [["ground", drawing.GROUNDS], ["finish", drawing.FINISHES], ["shape", drawing.SHAPES], ["way", drawing.WAYS], ["logo", drawing.LOGOS]]) check(`the drawing code knows every ${key} the designer may pick, and no other`, same([...bg.RECIPE_NAMES[key]].sort(), Object.keys(list).sort()));

// ---- nothing unchecked gets through
check("no usable ground or colors means no moving background at all", [null, 5, "flow", [], {}, { ground: "lava", colors }, { ground: "flow" }, { ground: "flow", colors: colors.slice(1) }, { ground: "flow", colors: [...colors.slice(1), "red"] }, { ground: "constructor", colors }].every((v) => bg.normalizeRecipe(v) === null && bg.backgroundColors(v) === null && bg.backgroundCss(v) === ""));
const wild = bg.normalizeRecipe({ ...plain, finish: "<script>", shape: "__proto__", way: 7, logo: "toString", mode: "neon", seed: 1e9, angle: NaN, size: -4, speed: "9", many: Infinity, evil: "discard;" });
check("unknown names fall back, numbers are pulled into their range, extra fields are dropped", wild.finish === "satin" && wild.shape === "none" && wild.way === "drift" && wild.logo === "pressed" && wild.mode === "dark" && wild.seed === 99 && wild.angle === 0 && wild.size === 0.4 && wild.speed === 1 && wild.many === 0.6 && !("evil" in wild));
check("a checked recipe checked again stays the same", (() => { const once = bg.normalizeRecipe(plain); const twice = bg.normalizeRecipe(once); return once.ground === twice.ground && once.colors.every((c, i) => { const [a, b] = [bg.toOklab(c), bg.toOklab(twice.colors[i])]; return Math.hypot(...a.map((v, j) => v - b[j])) < 0.02; }); })());
check("the drawing code never copies unknown words into the picture's program", (() => { const text = drawing.sceneFrom({ ...plain, finish: "EVIL", shape: "EVIL", way: "EVIL", logo: "EVIL", ground: "EVIL", seed: "EVIL", colors: ["EVIL", 1, null] }).main; return !text.includes("EVIL") && text.includes("void main"); })());
check("every name can be drawn", Object.entries(bg.RECIPE_NAMES).every(([key, list]) => list.every((value) => { const text = drawing.sceneFrom(bg.normalizeRecipe({ ...plain, [key]: value })).main; return text.includes("void main") && !/undefined|NaN|\[object/.test(text); })));
check("the drawing code loads nothing and writes no page code", !/https?:\/\/|fetch\(|XMLHttp|WebSocket|innerHTML|insertAdjacent|\beval\(|import\(|localStorage|cookie/.test(source));

// ---- words stay readable on every one of them
const kinds = ["Roofing", "Tree service", "Dog grooming", "Carpentry", "Plumbing", "Nail salon", "Auto repair", "Coffee shop", "Law firm", "Chess lessons", "Oyster cart", "Driving school"];
const crowd = Array.from({ length: 480 }, (_, i) => ({ businessName: `Business number ${i}`, businessType: kinds[i % kinds.length] })).map((who) => bg.recipeFor(who));
const worst = (c) => Math.min(...c.behind.flatMap((color) => [c.text, c.muted, c.accent].map((ink) => bg.contrast(ink, blend(color, c.paper, c.glass)))), bg.contrast(c.onButton, c.button), bg.contrast(c.onButton, c.buttonEnd));
function blend(a, b, share) { const part = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); const [x, y] = [part(a), part(b)]; return `#${x.map((v, i) => Math.round(v * (1 - share) + y[i] * share).toString(16).padStart(2, "0")).join("")}`; }
const lowest = Math.min(...crowd.map((r) => worst(bg.backgroundColors(r))));
check("480 businesses: every word and every button reads well (4.5 or more) over every color of its background", lowest >= 4.5, lowest.toFixed(2));
const seeded = (i) => `#${(bg.seedNumber(`c${i}`) & 0xffffff).toString(16).padStart(6, "0")}`;
const odd = Array.from({ length: 400 }, (_, i) => bg.normalizeRecipe({ ground: "flow", mode: i % 2 ? "light" : "dark", colors: [0, 1, 2, 3].map((k) => seeded(i * 4 + k)) }));
const lowestOdd = Math.min(...odd.map((r) => worst(bg.backgroundColors(r))));
check("also with any four colors an AI could name", lowestOdd >= 4.5, lowestOdd.toFixed(2));
check("the page's colors are only colors and numbers", crowd.slice(0, 60).every((r) => /^:root:is\(#scene,\[data-scene="custom"\]\)\{color-scheme:(dark|light);(--[a-z0-9-]+:(#[0-9a-f]{6}|rgba\([\d.,]+\)|[\d,]+);?)+\}$/.test(bg.backgroundCss(r))), bg.backgroundCss(crowd[0]).slice(0, 300));

// ---- everyone different
check("the same business gets the same picture again, the next try another one", same(bg.recipeFor({ businessName: "Rivera", businessType: "Plumbing" }), bg.recipeFor({ businessName: " rivera ", businessType: "Plumbing" })) && !same(bg.recipeFor({ businessName: "Rivera", businessType: "Plumbing" }), bg.recipeFor({ businessName: "Rivera", businessType: "Plumbing" }, 1)));
const shown = []; let most = 0; let stuck = 0;
for (let i = 0; i < 300; i += 1) {
  const who = { businessName: `Shop ${i}`, businessType: kinds[i % kinds.length] }; let found = null; let attempt = 0;
  for (; attempt < 60 && !found; attempt += 1) { const recipe = bg.recipeFor(who, attempt); if (shown.every((other) => backgroundDistance(recipe, other) >= BACKGROUND_NEEDS)) found = recipe; }
  if (found) shown.push(found); else stuck += 1;
  most = Math.max(most, attempt);
}
check("300 clients in a row, 25 of each trade: nobody's background is close to an earlier one", stuck === 0 && shown.length === 300, `${stuck} stuck, ${most} tries`);

console.log(failures ? `\n${failures} failed.` : "\nAll site background checks passed.");
process.exit(failures ? 1 : 0);
