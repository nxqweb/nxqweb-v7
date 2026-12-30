// May this drawing be shown? The code check (drawn-site.mjs), the words (design-check.mjs), and "too close to another client's site". Plain rules with numbers, no AI, no network.
import { ownWords, wordProblems, wordRuns } from "./design-check.mjs";
import { checkDrawing } from "./drawn-site.mjs";
import { toOklab } from "./site-background.mjs";

// ---- what is remembered about a drawing, so the next one can stay away from it: never the client's name, words or details ----
//   gist    one plain line about the picture, written by the AI without names ("practice ground from straight above, low sun")
//   prints  the first and the middle screen as 16 by 10 dots of color
//   code    scrambled pieces of the scripts and styles; runs: scrambled word groups of the headline
export const PRINT = Object.freeze({ wide: 16, high: 10 });
const PRINT_SHAPE = new RegExp(`^[0-9a-f]{${PRINT.wide * PRINT.high * 3}}$`);
function scramble(text) { let h = 5381; for (let i = 0; i < text.length; i += 1) h = (Math.imul(h, 33) ^ text.charCodeAt(i)) >>> 0; return h; }
export function codeMark(files, keep = 96) {
  const code = Object.keys(files).filter((n) => /\.(?:js|css)$/.test(n)).sort().map((n) => files[n]).join("\n").replace(/\/\*[\s\S]*?\*\/|(?<![:"'])\/\/.*$/gm, " ");
  const parts = code.match(/[A-Za-z_$][\w$-]*|\d+(?:\.\d+)?|[^\s\w]/g) ?? []; const seen = new Set();
  for (let i = 0; i + 10 <= parts.length; i += 1) seen.add(scramble(parts.slice(i, i + 10).join(" ")));
  return [...seen].sort((a, b) => a - b).slice(0, keep).map((n) => n.toString(36)); // the smallest ones: two texts that share a third of their pieces share about a third of these
}
export const drawingMark = ({ files, look, texts, headline }, gist, prints = []) => ({
  v: 2, gist, prints: prints.filter((p) => PRINT_SHAPE.test(p ?? "")).slice(0, 2), code: codeMark(files), fonts: [look.heading_font, look.body_font], colors: [look.colors.paper, look.colors.ink, look.colors.accent], runs: wordRuns(headline ?? texts[0] ?? ""),
});

const dots = (print) => Array.from({ length: print.length / 3 }, (_, i) => toOklab(`#${[0, 1, 2].map((k) => print[i * 3 + k].repeat(2)).join("")}`));
const mean = (list) => list.reduce((a, b) => a + b, 0) / (list.length || 1);
// far: how different two pictures are in light and color, 0 is the same. shape: how alike light and dark are spread, whatever the colors, 1 is the same.
export function pictureGap(a, b) {
  const [x, y] = [dots(a), dots(b)]; const far = mean(x.map((p, i) => Math.hypot(...p.map((v, k) => v - y[i][k]))));
  const [lx, ly] = [x, y].map((l) => { const m = mean(l.map((p) => p[0])); return l.map((p) => p[0] - m); }); const strong = Math.sqrt(mean(lx.map((v) => v * v)) * mean(ly.map((v) => v * v)));
  return { far, shape: strong < 0.0004 ? 0 : mean(lx.map((v, i) => v * ly[i])) / strong };
}
const LITTLE = new Set("a an and at by from in into of on one over seen straight the to under with above below inside close very light view its it as big small old new".split(" "));
const main = (gist) => new Set(String(gist ?? "").toLowerCase().match(/\p{L}{3,}/gu)?.filter((w) => !LITTLE.has(w)).map((w) => w.replace(/s$/, "")) ?? []);
export function sameIdea(a, b) { const [x, y] = [main(a), main(b)]; const both = [...x].filter((w) => y.has(w)).length; return x.size > 1 && y.size > 1 && both / Math.min(x.size, y.size) >= 0.6; }
const share = (a, b) => { const other = new Set(b); return a.length ? a.filter((n) => other.has(n)).length / Math.max(a.length, b.length) : 0; };
// The reason this drawing may not be shown next to these others, or "".
export function drawnTooClose(mine, others) {
  for (const other of others ?? []) {
    if (other?.v !== 2) continue;
    if (share(mine.code, other.code ?? []) > 0.3) return "A large part of the code is the same as on another site of the studio. Draw this one from its own idea, with its own scene and layout.";
    for (const a of mine.prints) for (const b of (other.prints ?? []).filter((p) => PRINT_SHAPE.test(p))) { const { far, shape } = pictureGap(a, b); if (far < 0.05 || (shape > 0.93 && far < 0.25)) return "At a glance it looks like another site of the studio. Change the view, the composition and the light, not only the colors."; }
    if (mine.runs.some((run) => (other.runs ?? []).includes(run))) return "The headline shares a phrase with another site. Say it in a way only this business could.";
    if (mine.fonts[0] === other.fonts?.[0] && mine.fonts[1] === other.fonts?.[1] && mean(mine.colors.map((c, i) => { const [x, y] = [toOklab(c), toOklab(other.colors?.[i] ?? "#000000")]; return Math.hypot(...x.map((v, k) => v - y[k])); })) < 0.06) return "The lettering and the colors are the same as on another site. Choose lettering that comes from this business.";
  }
  return "";
}

const codeLike = (t) => /[;{}]|\d(?:px|vw|em|%)|rgba?\(|hsla?\(|uniform |void /.test(t);
const words = (t) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
// files: what the AI handed over. facts: all the client told us, as one text. Returns { reasons } when it goes back, or { drawing, mark }.
export function judgeDrawing(files, { parse, services = [], facts = "", trade = "", gist = "", prints = [], others = [] }) {
  const read = checkDrawing(files, { parse, services }); if (read.problems.length) return { reasons: read.problems };
  const { nodes, look, texts, said } = read; const reasons = [];
  const headline = (function find(list) { for (const n of list) if (typeof n !== "string") { if (n.tag === "h1") return n; const f = find(n.children); if (f) return f; } return null; })(nodes); const title = (function flat(n) { return typeof n === "string" ? n : n.children.map(flat).join(" "); })(headline).replace(/\s+/g, " ").trim();
  const all = [...new Set([look.title, look.description, ...texts, ...said.filter((t) => !codeLike(t))])];
  reasons.push(...wordProblems(all, facts));
  if (words(title).length < 2 || words(title).length > 14) reasons.push("The <h1> needs 2 to 14 words.");
  const placeholder = all.find((t) => /\b(?:lorem ipsum|placeholder|coming soon|your (?:photo|picture|logo|text|image)s? here|insert )\b/i.test(t)); if (placeholder) reasons.push(`"${placeholder.slice(0, 60)}" is a placeholder. The page has to look finished today.`);
  if (texts.some((t) => /\p{Extended_Pictographic}/u.test(t))) reasons.push("No emoji. Draw it, or leave it out.");
  const own = ownWords(facts); const trades = new Set(words(trade)); const used = new Set(texts.flatMap(words).filter((w) => own.has(w) && !trades.has(w))); const wanted = Math.min(8, Math.floor(own.size * 0.25));
  if (used.size < wanted) reasons.push(`Only ${used.size} of the client's own words are on the page. Use more of what they told us.`);
  if (texts.map(words).flat().length < 60) reasons.push("There is too little to read. A visitor has to learn what this business does, for whom and how to reach it.");
  if (reasons.length) return { reasons: [...new Set(reasons)].slice(0, 10) };
  const mark = drawingMark({ files, look, texts, headline: title }, gist, prints); const close = drawnTooClose(mark, others);
  return close ? { reasons: [close] } : { drawing: { files, look, nodes }, mark };
}
