// The two checks every made-to-order design has to pass before a client sees it: "too close to another client's site" and "reads or looks like it came off a shelf".
// Both are plain rules with numbers, so a test can prove them and a failed design goes back to the designer with the reason. Pure functions, no network.
import { unsupportedMarketingClaimRules } from "./ai-grounding.mjs";
import { normalizeRecipe, RECIPE_NAMES, toOklab, toOklch } from "./site-background.mjs";

// ---- what is remembered about a design: choices and scrambled word groups, never the client's words, name or details ----
const words = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f']/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
function scramble(text) { let h = 5381; for (const c of text) h = (Math.imul(h, 33) ^ c.codePointAt(0)) >>> 0; return h.toString(36); }
export function wordRuns(text, size = 4) { const list = words(text); return [...new Set(list.slice(0, Math.max(0, list.length - size + 1)).map((_, i) => scramble(list.slice(i, i + size).join(" "))))].slice(0, 60); }

export function fingerprint(design) {
  const r = normalizeRecipe(design?.look?.recipe); const look = design?.look ?? {};
  return {
    v: 1,
    bg: r ? { ground: r.ground, finish: r.finish, shape: r.shape, way: r.way, logo: r.logo, mode: r.mode, size: r.size, angle: r.angle, colors: r.colors } : null,
    page: { opening: look.opening ?? "", fonts: look.fonts ?? "", services: look.services ?? "", corners: look.corners ?? "", logo: look.logo_spot ?? "", order: (design?.order ?? []).slice(0, 14) },
    runs: wordRuns([design?.copy?.headline, design?.copy?.subheadline].filter(Boolean).join(" . ")),
  };
}

// ---- too close: points for what is really different. The most that color alone can earn is 4, the least a background needs is 5, so a recolored copy can never pass. ----
export const BACKGROUND_NEEDS = 5;
export const PAGE_NEEDS = 3;
const gap = (a, b) => { const [x, y] = [toOklab(a), toOklab(b)]; return Math.hypot(...x.map((v, i) => v - y[i])); };
export function backgroundDistance(a, b) {
  if (!a || !b) return a === b ? 0 : 12;
  const near = a.ground === b.ground;
  const angle = Math.min(1, Math.abs(a.angle - b.angle) / 45); const size = Math.min(1, Math.abs(Math.log(a.size / b.size)) / 0.7);
  const color = Math.min(3, (gap(a.colors[1], b.colors[1]) + gap(a.colors[2], b.colors[2]) + gap(a.colors[3], b.colors[3])) * 6);
  return (near ? Math.max(angle, size) : 3) + (a.logo === b.logo ? 0 : 2) + (a.shape === b.shape ? 0 : 1.5) + (a.finish === b.finish ? 0 : 1) + (a.shape !== "none" && b.shape !== "none" && a.way !== b.way ? 0.5 : 0) + (a.mode === b.mode ? 0 : 1) + color;
}
const edits = (a, b) => { let row = b.map((_, i) => i + 1); a.forEach((x, i) => { let last = i; let left = i + 1; row = b.map((y, j) => { const next = Math.min(left + 1, row[j] + 1, last + (x === y ? 0 : 1)); last = row[j]; left = next; return next; }); }); return b.length ? row.at(-1) : a.length; };
export function pageDistance(a, b) {
  const differ = (key, points) => (a[key] === b[key] ? 0 : points);
  return differ("opening", 1.5) + differ("fonts", 1.5) + differ("services", 1) + differ("corners", 0.5) + differ("logo", 0.5) + Math.min(3, edits(a.order, b.order) * 0.75);
}
// The reason this design may not be shown next to these others, or "". others: fingerprints of every other client's site (and of the designs shown beside it).
export function tooClose(mine, others) {
  for (const other of others) {
    if (other?.v !== 1) continue;
    const background = backgroundDistance(mine.bg, other.bg);
    if (mine.bg && background < BACKGROUND_NEEDS) return `The background is too close to another site (${background.toFixed(1)} of ${BACKGROUND_NEEDS} points). Choose a different ground, a different way to show the logo or other shapes. New colors alone are not enough.`;
    const page = pageDistance(mine.page, other.page);
    if (page < PAGE_NEEDS && background < BACKGROUND_NEEDS + 2) return `The page is built almost like another site (${page.toFixed(1)} of ${PAGE_NEEDS} points). Change the opening, the lettering or the order and kinds of sections.`;
    if (mine.runs.some((run) => (other.runs ?? []).includes(run))) return "The opening words share a phrase with another site. Say it in a way only this business could.";
  }
  return "";
}

// The free fix for a background that is too close: keeps the colors and the idea, changes one part after the other until it stands apart. No AI call. null = nothing fits, then a new design is needed.
export function moveAway(design, others, mark = fingerprint) {
  const { recipe } = design.look; let turn = 0; const pages = pageMoves(design.look);
  const after = (list, value, step) => list[(list.indexOf(value) + step) % list.length];
  for (const keys of [[], ["logo"], ["finish", "logo"], ["shape", "logo"], ["shape", "logo", "finish"], ["ground"], ["ground", "logo"], ["ground", "logo", "shape"]]) for (let step = 1; step < (keys.length ? 14 : 2); step += 1) {
    turn += 1; const next = keys.length ? normalizeRecipe({ ...recipe, ...Object.fromEntries(keys.map((key, i) => [key, after(RECIPE_NAMES[key], recipe[key], step + i)])), seed: (recipe.seed + turn * 7.3) % 99, angle: ((recipe.angle + turn * 17 + 90) % 180) - 90 }) : recipe;
    for (const page of pages) { const found = { ...design, look: { ...design.look, ...page, recipe: next } }; if (!tooClose(mark(found), others)) return found; }
  }
  return null;
}
// How the page itself may give way: the opening, the service layout, the corners and the logo's place. The lettering stays, it carries the character of the business.
function pageMoves(look) {
  const other = (key, step) => { const list = OPEN_TO_CHANGE[key]; return { [key]: list[(list.indexOf(look[key]) + step) % list.length] }; };
  const moves = [{}]; for (let i = 1; i < 4; i += 1) moves.push(other("opening", i), { ...other("opening", i), ...other("services", i) }, { ...other("opening", i), ...other("services", 1), ...other("corners", 1) }, { ...other("opening", i), ...other("services", 1), ...other("corners", 1), ...other("logo_spot", i) });
  return moves;
}
const OPEN_TO_CHANGE = { opening: ["split", "centered", "block", "type"], services: ["cards", "list"], corners: ["sharp", "soft", "round"], logo_spot: ["header", "bar_center", "bar_right", "footer", "header_panel"] };

// ---- off the shelf: words and looks people know from pages nobody thought about ----
const FILLER = [
  "elevate", "unlock", "unleash", "seamless*", "cutting edge", "state of the art", "world class", "next level", "game chang*", "look no further", "one stop shop", "we ve got you covered", "got you covered", "your trusted partner", "trusted partner",
  "passionate about", "committed to excellence", "dedicated to providing", "quality you can trust", "where quality meets", "where passion meets", "transform your", "experience the difference", "second to none", "tailored to your needs", "tailored solutions",
  "innovative solutions", "comprehensive solutions", "in today s", "fast paced world", "take the hassle", "bring your vision to life", "vision to life", "exceed your expectations", "exceeding expectations", "high quality", "top notch", "nestled", "delve", "embark",
  "tapestry", "testament to", "not just a", "more than just", "whether you re", "welcome to our website", "discover the", "crafted with care", "with care and precision", "attention to detail", "peace of mind", "satisfaction guaranteed", "lorem ipsum",
];
const fillerRule = new RegExp(`(?<![\\p{L}])(?:${FILLER.map((f) => f.replace(/\*/g, "\\p{L}*").replace(/ /g, "[ '\u2019]+")).join("|")})(?![\\p{L}])`, "iu");
const spoken = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const numbersIn = (text) => String(text).replace(/(\d)[,\u00a0](?=\d{3})/g, "$1").match(/\d+(?:[.:]\d+)?/g) ?? [];
export function knownNumbers(facts) { const spelled = words(facts).filter((w) => Object.hasOwn(spoken, w)).map((w) => String(spoken[w])); return new Set([...numbersIn(facts), ...spelled].map((n) => n.replace(/\.0+$|(?<=\.\d)0$/, "").replace(/:00$/, ""))); }
export const numbersNotIn = (text, known) => numbersIn(text).filter((n) => !known.has(n.replace(/\.0+$|(?<=\.\d)0$/, "").replace(/:00$/, "")));
// The planner's own list of promises only the client can make (ai-grounding.mjs), and a few more that belong to made-up small-business pages.
const PROMISES = [...unsupportedMarketingClaimRules.map(([label, rule, support]) => [label, rule, support]), ["how it is owned", /\b(?:family|locally|woman|veteran)[- ](?:owned|run)\b/i], ["how long it exists", /\b(?:since|established in|est\.?) (?:19|20)\d\d\b/i], ["free things", /\bfree (?:delivery|shipping|pickup|parking|samples?)\b/i], ["organic or handmade", /\b(?:organic|handmade|home ?made|locally sourced)\b/i]].map(([label, rule, support]) => [label, rule, support ?? rule]);
const COMMON = new Set("around people everyone always never every really nice good great things thing come comes like want know make made makes time times the and for with your you our are was that this from have has will can all any but not they them their there here about into over what when where who how why which more most some just only very also than then its it's one two business company service services customer customers client clients website site page work home people local near area open best good great new make made want need like really kind sort thing things".split(" "));
// Words that are this business's own: from what the client said, minus the words every business uses.
export const ownWords = (facts) => new Set(words(facts).filter((w) => w.length > 3 && !COMMON.has(w) && !COMMON.has(w.replace(/['\u2019]?s$/, ""))));

// What no text on a client's site may say, whoever wrote it: filler, numbers and promises the client never gave. parts: one text per line or block.
export function wordProblems(parts, facts) {
  const problems = []; const known = knownNumbers(facts);
  for (const part of parts) {
    const filler = fillerRule.exec(part); if (filler) problems.push(`"${filler[0]}" is a filler phrase. Say what really happens instead.`);
    const strange = numbersNotIn(part, known); if (strange.length) problems.push(`The number ${strange[0]} did not come from the client. Leave it out.`);
    for (const [label, rule, support] of PROMISES) { const claim = rule.exec(part); if (claim && !support.test(facts)) problems.push(`"${claim[0]}" is a promise the client never made (${label}). Leave it out.`); }
    if (/[\u2014]|!{1,}.*!/.test(part)) problems.push("No long dashes and no piles of exclamation marks.");
  }
  return [...new Set(problems)];
}
// design: { look, copy, sections }. facts: everything the client told us, as one text. Returns the reasons, worst first; an empty list means it may be shown.
export function shelfProblems(design, facts, { trade = "", askedPurple = /\b(purple|violet|lavender|lilac|indigo)\b/i.test(facts) } = {}) {
  const problems = []; const copy = design?.copy ?? {};
  const parts = [...Object.values(copy).flat(3), ...(design?.sections ?? []).flatMap((s) => JSON.stringify(s, (key, value) => (["kind", "look", "after", "id"].includes(key) ? undefined : value)).match(/(?<=":|\[|,)"(?:[^"\\]|\\.)*"(?!:)/g) ?? []).map((t) => JSON.parse(t))].map((t) => (typeof t === "string" ? t : Object.values(t ?? {}).join(" . "))).filter(Boolean);
  const all = parts.join(" . ");
  problems.push(...wordProblems(parts, facts));
  const own = ownWords(facts); const tradeWords = new Set(words(trade).flatMap((w) => [w, `${w}s`, w.replace(/s$/, "")])); const opening = words(`${copy.headline ?? ""} ${copy.subheadline ?? ""}`).filter((w) => !tradeWords.has(w)); // the name of the trade alone does not make it theirs
  if (own.size > 3 && !opening.some((w) => own.has(w) || own.has(w.replace(/s$/, "")) || own.has(`${w}s`))) problems.push("The opening could stand on any site. Use something only this client told us.");
  const used = new Set(words(all).filter((w) => own.has(w))); const wanted = Math.min(6, Math.floor(own.size * 0.4));
  if (used.size < wanted) problems.push(`Only ${used.size} of the client's own words are on the page. Use more of what they told us.`);
  if (words(copy.headline).length > 12) problems.push("The headline is too long. Twelve words at most.");
  const lines = parts.map((p) => words(p).join(" ")).filter((p) => p.length > 24); if (new Set(lines).size < lines.length) problems.push("The same sentence is on the page twice.");
  const recipe = normalizeRecipe(design?.look?.recipe);
  if (recipe && !askedPurple) { const hues = recipe.colors.slice(1, 3).map(toOklch).filter(([, c]) => c > 0.05).map(([, , h]) => h); if (hues.length && hues.every((h) => h > 268 && h < 325)) problems.push("Purple is the color every machine-made page has. Pick colors that belong to this business."); }
  const needed = own.size < 12 ? 1 : 2; // someone who told us little cannot fill much without inventing things
  if ((design?.sections ?? []).length < needed) problems.push(`The page needs at least ${needed === 1 ? "one section" : "two sections"} made for this business.`);
  const kinds = (design?.sections ?? []).map((s) => `${s.kind}/${s.look}`); if (new Set(kinds).size < kinds.length) problems.push("Two sections are built the same way. Give one of them another form.");
  return [...new Set(problems)].slice(0, 8);
}
