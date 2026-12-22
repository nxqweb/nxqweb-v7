// Turns one long, spoken or typed description of one or several products into product drafts the client can check. Plain rules only: no AI, no network, no cost.
// The promise to keep: nothing is made up. A price, a count or a size is filled in only when it was said; whatever was not said stays empty and the screen asks for it.
// Whatever these rules did not understand stays in the description in the client's own words, or is handed back as `leftover`, so no words are lost silently.

export type TalkedOption = { title: string; price: number | null; quantity: number | null };
export type TalkedFact = { label: string; value: string };
export type TalkedProduct = {
  name: string;
  shortDescription: string;
  description: string;
  productType: "physical" | "digital" | "service";
  price: number | null;
  compareAt: number | null;
  quantity: number | null;
  category: string;
  facts: TalkedFact[];
  options: TalkedOption[];
  severalPrices: boolean; // more than one price was said and it is not clear which one counts
};
export type TalkResult = { products: TalkedProduct[]; leftover: string; tooMany: boolean };

export const maxTalkLength = 20_000;
export const maxTalkProducts = 25;
const limits = { name: 120, short: 160, description: 4000, facts: 12, options: 20, label: 60, value: 300, category: 60 };
const maxPrice = 1_000_000;
const maxQuantity = 1_000_000;

// ---------------------------------------------------------------- numbers, spoken or written
const small: Record<string, number> = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const tens: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const word = `(?:${[...Object.keys(small), ...Object.keys(tens), "hundred", "thousand", "dozen"].sort((a, b) => b.length - a.length).join("|")})`;
const digits = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?";
const words = `(?:an?\\s+(?:hundred|thousand|dozen)|${word})(?:(?:\\s+and\\s+|[\\s-]+)${word})*`;
const num = `(?<![\\w.])(?:${digits}|${words})(?![\\w]|\\.\\d)`;

// "twenty five" is 25. For money, "nineteen ninety nine" is 19.99; for anything else two numbers in a row are unclear and give null.
export function readNumber(raw: string, money = false): number | null {
  const text = raw.trim().toLowerCase();
  if (/^\d/.test(text)) {
    const value = Number(text.replace(/,/g, ""));
    return Number.isFinite(value) ? value : null;
  }
  const groups: number[] = [];
  let total = 0;
  let current: number | null = null;
  for (const token of text.split(/[\s-]+/)) {
    if (token === "and" || token === "a" || token === "an") continue;
    if (token === "hundred") { current = (current ?? 1) * 100; continue; }
    if (token === "dozen") { current = (current ?? 1) * 12; continue; }
    if (token === "thousand") { total += (current ?? 1) * 1000; current = null; continue; }
    const value = small[token] ?? tens[token];
    if (value === undefined) return null;
    if (current === null) current = value;
    else if (current % 100 === 0 && current > 0) current += value;
    else if (current % 10 === 0 && current % 100 >= 20 && value > 0 && value < 10) current += value;
    else { groups.push(total + current); total = 0; current = value; }
  }
  groups.push(total + (current ?? 0));
  if (groups.length === 1) return groups[0];
  if (money && groups.length === 2 && groups[1] >= 10 && groups[1] < 100) return groups[0] + groups[1] / 100;
  return null;
}

// Every number the words can be heard as, for checking somebody else's reading (src/lib/talkSorter.ts): "two twenty dollars" gives 2, 20 and 2.20.
export function saidNumbers(raw: string): Set<number> {
  const text = raw.toLowerCase().replace(/[’‘]/g, "'");
  const said = new Set<number>();
  const add = (value: number | null) => { if (value !== null) said.add(Math.round(value * 100) / 100); };
  for (const m of text.matchAll(new RegExp(digits, "g"))) { const value = readNumber(m[0]); add(value); if (value !== null && value < 100) add(value / 100); }
  for (const m of text.matchAll(new RegExp(`(${digits})\\s*(?:dollars?|bucks?)?\\s*(?:and\\s+)?(\\d{1,2})\\s*cents?`, "g"))) add((readNumber(m[1]) ?? 0) + Number(m[2]) / 100);
  for (const m of text.matchAll(new RegExp(`${words}(?:\\s+(?:dollars?|bucks?)\\s+(?:and\\s+)?${words})?`, "g"))) {
    const parts = m[0].split(/[\s-]+/).filter((part) => part !== "and" && !/^(?:dollars?|bucks?)$/.test(part)).slice(0, 40);
    for (let from = 0; from < parts.length; from += 1) for (let to = from + 1; to <= Math.min(parts.length, from + 7); to += 1) {
      const piece = parts.slice(from, to).join(" ");
      const value = readNumber(piece);
      add(value); add(readNumber(piece, true));
      if (value !== null && value < 100) add(value / 100);
    }
  }
  if (/\bcouple\b|\bpair\b/.test(text)) said.add(2);
  if (/\bhalf (?:a )?dozen\b/.test(text)) said.add(6);
  if (/\b(?:sold out|out of stock|none left|no stock)\b/.test(text)) said.add(0);
  return said;
}

// ---------------------------------------------------------------- small helpers
type Span = { start: number; end: number };
const all = (source: string, text: string) => [...text.matchAll(new RegExp(source, "gi"))];
const overlaps = (spans: Span[], start: number, end: number) => spans.some((span) => start < span.end && end > span.start);
const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/\s+([,.!?;:])/g, "$1").trim();
const sentence = (text: string) => { const clean = tidy(text).replace(/^[\s,.;:–-]+|[\s,;:–-]+$/g, ""); return clean ? clean[0].toUpperCase() + clean.slice(1) + (/[.!?]$/.test(clean) ? "" : ".") : ""; };
const capital = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : "");
const cut = (text: string, max: number) => { if (text.length <= max) return text; const short = text.slice(0, max); return short.slice(0, Math.max(short.lastIndexOf(" "), max - 30)).trim(); };

// Where a new thought starts when somebody talks without punctuation.
const thought = "(?:it(?:'s|s| is| has| comes| costs| smells| burns| weighs| was| used)|they(?:'re| are| come| cost| have| smell)|(?:the )?price (?:is|of|will)|priced at|costs?|i have|i've|we have|we've|comes? in|available in|made (?:of|from|with|out)|(?:the )?category|used to be|sells? for|quantity|put (?:it|them|this))\\b";
function clauses(text: string): Array<Span & { text: string }> {
  const found: Array<Span & { text: string }> = [];
  let start = 0;
  const push = (end: number) => { if (text.slice(start, end).trim()) found.push({ start, end, text: text.slice(start, end) }); };
  for (const match of all(`[!?;\\n]+|\\.(?=\\s|$)|,?\\s+(?:(?:and|so|but)\\s+)?(?=${thought})`, text)) {
    push(match.index);
    start = match.index + match[0].length;
  }
  push(text.length);
  return found;
}

// ---------------------------------------------------------------- prices
type Price = Span & { value: number; was: boolean; option: string; labelStart: number };
const size = `(?:extra[\\s-]?(?:small|large)|x[\\s-]?(?:small|large)|small|medium|large|x{1,3}l|(?:${digits}|${words})[\\s-]?(?:oz|ounces?|ml|lbs?|pounds?|inch(?:es)?|gallons?|liters?|grams?|packs?|count))`;
const notMoney = "(?!\\s*(?:%|percent|oz\\b|ounces?|ml\\b|lbs?\\b|pounds?|inch|feet|ft\\b|hours?|hrs?\\b|minutes?|days?|weeks?|people|persons?|grams?|gallons?|liters?|packs?\\b|of (?:them|these|those)|in stock|left\\b|available))";
function findPrices(text: string): Price[] {
  const prices: Price[] = [];
  const add = (start: number, end: number, value: number | null) => {
    if (value === null || value < 0 || value > maxPrice || overlaps(prices, start, end)) return;
    const before = text.slice(Math.max(0, start - 45), start);
    if (/(?:shipping|delivery|deposit|tax)(?:\s+(?:is|costs?|for|of|fee|will be))*\s*:?\s*$/i.test(before) || /^\s*(?:(?:for|in|of)\s+)?(?:shipping|delivery|deposit|tax)\b/i.test(text.slice(end, end + 30))) return;
    const was = /(?:\bwas|used to be|used to (?:cost|sell for)|originally|normally|usually|regular(?:ly)?(?: price)?(?: is)?|compare at|instead of|down from|retails?(?: price)?(?: is| for| at)?)\s*:?\s*$/i.test(before);
    const label = before.match(new RegExp(`(?<![\\w])(${size})(?:\\s+(?:ones?|size))?\\s*(?:is|are|for|at|costs?|goes for|sells for|:|=|-)?\\s*$`, "i"))?.[1]
      ?? text.slice(end, end + 45).match(new RegExp(`^\\s*(?:each\\s+)?for\\s+(?:the|an?)\\s+(${size})(?![\\w])`, "i"))?.[1] ?? "";
    prices.push({ start, end, value: Math.round(value * 100) / 100, was, option: label.toLowerCase(), labelStart: before.toLowerCase().lastIndexOf(label.toLowerCase()) >= 0 && label ? start - before.length + before.toLowerCase().lastIndexOf(label.toLowerCase()) : start });
  };
  for (const m of all(`\\$\\s?(${digits})`, text)) add(m.index, m.index + m[0].length, readNumber(m[1], true));
  for (const m of all(`(${num})\\s*(?:dollars?|bucks?|usd)\\b(?:\\s*(?:and\\s+)?(${num})\\s*cents?\\b)?`, text)) {
    const whole = readNumber(m[1], true);
    const cents = m[2] ? readNumber(m[2]) : 0;
    add(m.index, m.index + m[0].length, whole === null || cents === null || cents > 99 ? null : whole + cents / 100);
  }
  for (const m of all(`(${num})\\s*cents?\\b`, text)) { const cents = readNumber(m[1]); add(m.index, m.index + m[0].length, cents === null ? null : cents / 100); }
  for (const m of all(`(\\b(?:price(?:d)?(?:\\s+(?:is|at|of|it at|will be|should be))*|costs?|sells? (?:it |them )?for|selling (?:it |them )?for|going for|used to be|regularly|originally|now (?:it's |only |just )?|it's now)\\s*[:=]?\\s*)(${num})${notMoney}`, text)) add(m.index + m[1].length, m.index + m[0].length, readNumber(m[2], true));
  return prices.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- how many there are
function findQuantity(text: string, prices: Span[]): { value: number | null; each: boolean; spans: Span[] } {
  const patterns: Array<[string, boolean]> = [
    [`(?:(?:i|we)(?:'ve| have)?(?: got)?\\s+)?(?:about |around |only |exactly )?(${num})\\s+of each(?: (?:size|color|colour|kind|one|scent|flavor))?`, true],
    [`(?:i|we)(?:'ve(?: got)?| have(?: got)?| got)\\s+(?:about |around |like |only |exactly )?(${num})(?=\\s*(?:of (?:them|these|those|it|the \\w+)|in stock|left|available|on hand|ready|right now|total|units?|pieces?|[.,;!?\\n]|$|and\\b))(?:\\s+(?:of (?:them|these|those|it|the \\w+)|in stock|left|available|on hand|ready|right now|total|units?|pieces?))*`, false],
    [`(?:there (?:are|is)\\s+)?(?:about |around |only )?(${num})\\s*(?:of them\\s*)?(?:in stock|on hand|available|left)\\b`, false],
    [`(?:quantity|qty|in stock|on hand|inventory|stock)\\s*(?:is|of|:|=)?\\s*(${num})`, false],
  ];
  for (const [pattern, each] of patterns) for (const m of all(pattern, text)) {
    const value = readNumber(m[1]);
    if (value === null || !Number.isInteger(value) || value > maxQuantity || overlaps(prices, m.index, m.index + m[0].length)) continue;
    return { value, each, spans: [{ start: m.index, end: m.index + m[0].length }] };
  }
  const gone = text.match(/\b(?:sold out|out of stock)\b/i);
  return gone ? { value: 0, each: true, spans: [{ start: gone.index ?? 0, end: (gone.index ?? 0) + gone[0].length }] } : { value: null, each: false, spans: [] };
}

// ---------------------------------------------------------------- choices, facts, category, name
const simpleChoices = new Set("black white red blue green yellow orange purple pink brown gray grey gold silver navy teal beige tan cream small medium large xs xl xxl xxxl".split(" "));
function findChoices(text: string): { titles: string[]; span: Span | null } {
  const m = text.match(new RegExp(`\\b(?:comes? in|available in|choose from|(?:colou?rs|sizes|scents|flavou?rs) (?:are|is))\\s*:?\\s*([^.!?;\\n]+)`, "i"));
  if (!m || m.index === undefined) return { titles: [], span: null };
  const stop = m[1].search(new RegExp(`,?\\s+(?:and\\s+)?${thought}`, "i"));
  const list = stop > 0 ? m[1].slice(0, stop) : m[1];
  const titles = list.split(/,|\band\b|\bor\b|&/i).flatMap((part) => {
    const item = tidy(part).replace(/^(?:the|sizes?|colou?rs?|scents?|flavou?rs?)\s+/i, "").replace(/\s+(?:sizes?|colou?rs?|scents?|flavou?rs?)$/i, "");
    const bits = item.split(" ");
    return bits.length > 1 && bits.every((bit) => simpleChoices.has(bit.toLowerCase())) ? bits : [item];
  }).filter(Boolean);
  const good = titles.length >= 2 && titles.length <= limits.options && titles.every((title) => title.split(" ").length <= 3 && !/^(?:an?|its?|my|our|your)\b/i.test(title) && !/\$|\bdollars?\b|\bbucks\b/i.test(title));
  return good ? { titles: [...new Set(titles.map((title) => capital(title.toLowerCase())))], span: { start: m.index, end: m.index + m[0].length - m[1].length + list.length } } : { titles: [], span: null };
}

const factPatterns: Array<[string, RegExp]> = [
  ["Material", /\bmade (?:out )?(?:of|from|with)\s+([^.,;!?\n]+)/i],
  ["Weight", /\bweighs?\s+(?:about |around )?([^.,;!?\n]+)/i],
  ["Burn time", /\bburns? (?:time (?:is|of) |for )(?:about |around |up to )?([^.,;!?\n]+)/i],
  ["Ingredients", /\bingredients?(?:\s+(?:are|is)|:)\s*([^.;!?\n]+)/i],
  ["Size", new RegExp(`((?:${num})\\s*(?:inches|inch|feet|foot|cm)?\\s*(?:by|x)\\s*(?:${num})(?:\\s*(?:inches|inch|feet|foot|cm)?\\s*(?:by|x)\\s*(?:${num}))?\\s*(?:inches|inch|feet|foot|cm))`, "i")],
];
function findFacts(text: string): TalkedFact[] {
  const facts: TalkedFact[] = [];
  for (const part of clauses(text)) for (const [label, pattern] of factPatterns) {
    const value = tidy(part.text.match(pattern)?.[1] ?? "").replace(/\s+(?:and|but|so)$/i, "");
    if (value && !facts.some((fact) => fact.label === label)) facts.push({ label, value: cut(value, limits.value) });
  }
  return facts.slice(0, limits.facts);
}

function findCategory(text: string): { value: string; span: Span | null } {
  const m = text.match(/\b(?:put (?:it|them|this|these) )?(?:in|under)\s+(?:the|my|a)?\s*((?:[\w'&-]+\s+){1,3}?)category\b/i)
    ?? text.match(/\b(?:the )?category\s*(?:is|:|=|should be|called|would be)\s*((?:(?!(?:and|it|the|price|i|we)\b)[\w'&-]+[ \t]*){1,3})/i);
  const value = tidy(m?.[1] ?? "");
  return m && m.index !== undefined && value ? { value: capital(cut(value, limits.category)), span: { start: m.index, end: m.index + m[0].length } } : { value: "", span: null };
}

const leadIn = /^(?:okay|ok|alright|all right|so|well|and|then|now|um+|uh+|this one is|this is|that is|that's|it is|it's|its|is|i want to (?:add|sell)|i want|i'd like to add|i would like to add|i have|i've got|we have|we've got|we sell|i sell|let's add|let's do|add|here is|here's|this|these|first|next)(?:\s+|\s*[:,-]\s*)/i;
function stripLeadIn(text: string): string {
  let rest = text.replace(/^[\s,.:;–-]+/, "");
  for (let i = 0; i < 8; i += 1) {
    const next = rest.replace(leadIn, "").replace(/^(?:the|an?|my|our|some)\s+/, ""); // articles only in lower case, so "The Boss Mug" keeps its name
    if (next === rest || !next.trim()) break;
    rest = next;
  }
  return rest;
}
function findName(text: string, taken: Span[]): { name: string; clauseStart: number; used: Span | null } {
  const stopAt = (raw: string, offset: number) => {
    const next = taken.filter((span) => span.start >= offset).map((span) => span.start - offset);
    return raw.slice(0, Math.min(raw.length, ...next));
  };
  const clean = (raw: string, maxWords: number) => {
    let name = raw.split(/[,:]|\s[–-]\s|\s+(?:that|which)\s/i)[0].replace(/\s+(?:for|is|are|at|and|costs?|priced|with)\s*$/i, "");
    if (name.trim().split(/\s+/).length > maxWords) name = name.split(/\s+(?:with|made|for|from|in)\s/i)[0];
    return capital(tidy(name.trim().split(/\s+/).slice(0, 10).join(" ")).replace(/[\s,.;:–-]+$/, "")).slice(0, limits.name);
  };
  const parts = clauses(text);
  for (const part of parts) {
    const m = part.text.match(/\b(?:called|named|name is|name:)\s+(.+)/i);
    if (!m || m.index === undefined) continue;
    const offset = part.start + m.index + m[0].length - m[1].length;
    const raw = stopAt(m[1], offset);
    const name = clean(raw, 8);
    if (name) return { name, clauseStart: -1, used: { start: part.start + m.index, end: offset + Math.min(raw.length, name.length + 1) } };
  }
  const first = parts[0];
  if (!first) return { name: "", clauseStart: -1, used: null };
  const raw = stripLeadIn(first.text);
  const offset = first.start + first.text.length - raw.length;
  const name = clean(stopAt(raw, offset), 6);
  return /[\p{L}\p{N}]/u.test(name) && !/^(?:product|item)s?$/i.test(name) && !new RegExp(`^(?:${thought})`, "i").test(name) ? { name, clauseStart: first.start, used: null } : { name: "", clauseStart: -1, used: null };
}

// ---------------------------------------------------------------- one product
const filler = new Set("a an and are at be about around but cost costs each exactly for from get go going got hand have i i've i'm in is it it's its just left like make me my now of okay on one ones only or price priced pricing quantity right sale sell selling sells size sizes small medium large extra so sold stock the them these they they're this those to total um uh used was we we've will with available there there's that that's ready want category put under regular regularly normally originally usually instead down called named name product item out units pieces".split(" "));
function readProduct(raw: string): TalkedProduct {
  const text = raw.replace(/[’‘]/g, "'").replace(/\b(?:um+|uh+|erm+)\b,?\s*/gi, "");
  const prices = findPrices(text);
  const quantity = findQuantity(text, prices);
  const category = findCategory(text);
  const choices = findChoices(text);
  const now = prices.filter((price) => !price.was);
  const priced = now.filter((price) => price.option);
  const labels = new Set(priced.map((price) => price.option));
  const perSize = labels.size >= 2 && labels.size === priced.length;

  const options: TalkedOption[] = perSize
    ? priced.map((price) => ({ title: capital(price.option), price: price.value, quantity: null }))
    : choices.titles.map((title) => ({ title, price: null, quantity: null }));
  if (quantity.each) for (const option of options) option.quantity = quantity.value;
  const facts = findFacts(text);
  if (perSize && choices.titles.length) facts.push({ label: "Choices", value: choices.titles.join(", ") });

  const price = perSize ? priced[0].value : now[0]?.value ?? null;
  const before = prices.find((item) => item.was)?.value ?? null;
  const spans: Span[] = [...prices.map((item) => ({ start: perSize ? item.labelStart : item.start, end: item.end })), ...quantity.spans, ...(category.span ? [category.span] : []), ...(options.length && !perSize && choices.span ? [choices.span] : [])];
  const found = findName(text, spans);
  const taken = found.used ? [...spans, found.used] : spans;

  // The description keeps the client's own words, without the parts that only said the price, the count, the category or the name.
  const lines: string[] = [];
  for (const part of clauses(text)) {
    let rest = "";
    for (let i = part.start; i < part.end; i += 1) rest += overlaps(taken, i, i + 1) ? " " : text[i];
    const shown = part.start === found.clauseStart ? stripLeadIn(rest) : rest;
    const said = (part.start === found.clauseStart ? shown.toLowerCase().replace(found.name.toLowerCase(), " ") : shown.toLowerCase()).match(/[\p{L}\p{N}']+/gu) ?? [];
    if (!said.some((token) => !filler.has(token))) continue;
    // A sentence with a price in the middle would read broken without it, so it stays whole; loose joining words at its ends go.
    const whole = overlaps(taken, part.start, part.end) && !/^\s*$/.test(rest) ? rest.replace(/\s+(?:for|is|are|at|and|costs?|only|just|,|the price is)\s*$/i, "") : shown;
    lines.push(sentence(part.start === found.clauseStart ? stripLeadIn(whole) : whole.replace(/^[\s,]*(?:and|so|but|then)\s+/i, "")));
  }
  const description = cut(lines.filter(Boolean).join(" "), limits.description);
  return {
    name: found.name,
    shortDescription: cut(lines.filter(Boolean)[0] ?? "", limits.short),
    description,
    productType: /\b(?:digital (?:download|product|file)|e-?book|downloadable)\b/i.test(text) ? "digital" : "physical",
    price,
    compareAt: before !== null && (price === null || before > price) ? before : null,
    quantity: options.length ? null : quantity.value,
    category: category.value,
    facts: facts.slice(0, limits.facts),
    options: options.slice(0, limits.options),
    severalPrices: !perSize && new Set(now.map((item) => item.value)).size > 1,
  };
}

// ---------------------------------------------------------------- several products in one go
const place = `(?:\\d{1,3}|(?:${Object.keys(tens).join("|")})(?:[\\s-]+(?:${Object.keys(small).slice(1, 10).join("|")}))?|${Object.keys(small).slice(1).sort((a, b) => b.length - a.length).join("|")})`;
const soundsLike: Record<string, number> = { won: 1, to: 2, too: 2, for: 4, ate: 8 }; // how "product two" is sometimes written down by dictation
function pieces(text: string): { chunks: string[]; before: string } {
  const marks: Span[] = [];
  let last = 0;
  for (const m of all(`\\b(?:(?:product|item)\\s+(?:number\\s+|#\\s*)?(${place}|won|too?|for|ate)(?![\\w]|\\s+of\\b)|(?:and\\s+)?(?:(?:the|my)\\s+)?(?:next|last|another|first|second|third|fourth|fifth|new)\\s+(?:product|item)|(?:and\\s+)?(?:the\\s+)?next one)\\s*(?:is|'s|will be|would be)?[\\s:,.–-]*`, text)) {
    if (m[1]) {
      const heard = soundsLike[m[1].toLowerCase()];
      const value = heard ?? readNumber(m[1]);
      if (value === null || (heard !== undefined && heard !== last + 1) || value <= last || value > 200) continue;
      last = value;
    } else last += 1;
    marks.push({ start: m.index, end: m.index + m[0].length });
  }
  if (marks.length) return { before: text.slice(0, marks[0].start), chunks: marks.map((mark, index) => text.slice(mark.end, marks[index + 1]?.start ?? text.length)) };
  const split = (parts: string[]) => parts.map((part) => part.trim()).filter(Boolean);
  const numbered = split(text.split(/^\s*(?:\d{1,3}[.)]|[-*•])\s+/m));
  if ((text.match(/^\s*(?:\d{1,3}[.)]|[-*•])\s+/gm) ?? []).length >= 2) return /^\s*(?:\d{1,3}[.)]|[-*•])\s/.test(text) ? { before: "", chunks: numbered } : { before: numbered[0], chunks: numbered.slice(1) };
  for (const parts of [split(text.split(/\n\s*\n/)), split(text.split(/\n/))]) {
    // A list of products: most lines have a price of their own. "Small $5" on a line is a size of the product above, not a product.
    const priced = parts.filter((part) => findPrices(part).length > 0);
    if (priced.length >= 2 && priced.length * 2 > parts.length && !parts.some((part) => new RegExp(`^${size}(?![\\w])\\s*(?:\\$|:|-|is|for|\\d)`, "i").test(part))) return { before: "", chunks: parts };
  }
  return { before: "", chunks: [text] };
}

export function productsFromTalk(input: string): TalkResult {
  const text = String(input ?? "").replace(/\r\n?/g, "\n").replace(/[’‘]/g, "'").replace(/\p{Cf}/gu, "").slice(0, maxTalkLength).replace(/<[^<>\n]{0,200}>/g, " ").replace(/[<>]/g, " ");
  if (!/[\p{L}\p{N}]/u.test(text)) return { products: [], leftover: "", tooMany: false };
  const { chunks, before } = pieces(text);
  const useful = chunks.filter((chunk) => /[\p{L}\p{N}]/u.test(chunk));
  const opening = (before.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((token) => !filler.has(token));
  const over = useful.slice(maxTalkProducts);
  return {
    products: useful.slice(0, maxTalkProducts).map(readProduct),
    leftover: tidy([opening.length > 3 ? before : "", ...over].join(" ")),
    tooMany: over.length > 0,
  };
}

// ---------------------------------------------------------------- checking and saving
export const emptyTalkedProduct: TalkedProduct = { name: "", shortDescription: "", description: "", productType: "physical", price: null, compareAt: null, quantity: null, category: "", facts: [], options: [], severalPrices: false };

export function missingFrom(product: TalkedProduct): string[] {
  const missing: string[] = [];
  if (!/[a-z0-9]/i.test(product.name)) missing.push("a name");
  if (product.price === null && !(product.options.length > 0 && product.options.every((option) => option.price !== null))) missing.push("a price");
  return missing;
}
export const countIsMissing = (product: TalkedProduct) => (product.options.length ? product.options.some((option) => option.quantity === null) : product.quantity === null);

// "This one belongs to the product above": puts two cards back together when the split was wrong. What the first card already has wins.
export function joinProducts(first: TalkedProduct, second: TalkedProduct): TalkedProduct {
  return {
    ...first,
    name: first.name || second.name,
    description: cut([first.description, second.name && first.name && !second.description.toLowerCase().includes(second.name.toLowerCase()) ? sentence(second.name) : "", second.description].filter(Boolean).join(" "), limits.description),
    shortDescription: first.shortDescription || second.shortDescription,
    price: first.price ?? second.price,
    compareAt: first.compareAt ?? second.compareAt,
    quantity: first.quantity ?? second.quantity,
    category: first.category || second.category,
    facts: [...first.facts, ...second.facts.filter((fact) => !first.facts.some((known) => known.label === fact.label))].slice(0, limits.facts),
    options: first.options.length ? first.options : second.options,
    severalPrices: first.severalPrices || (first.price !== null && second.price !== null && first.price !== second.price),
  };
}

// The shape the existing save function takes (save_my_commerce_product, always a NEW private draft: no id is ever sent, so an existing product cannot be changed from here).
export function payloadFromTalk(product: TalkedProduct) {
  const base = product.price ?? product.options.find((option) => option.price !== null)?.price ?? 0;
  const stock = (title: string, price: number, quantity: number | null) => ({ title, sku: "", price, inventory_quantity: quantity ?? 0, reserved_quantity: 0, incoming_quantity: 0, low_stock_threshold: 5, reorder_point: 5, inventory_location: "", inventory_policy: "deny", option_values: {} });
  return {
    name: product.name.trim(),
    short_description: product.shortDescription.trim(),
    description: product.description.trim(),
    product_type: product.productType,
    base_price: base,
    compare_at_price: product.compareAt !== null && product.compareAt > base ? String(product.compareAt) : "",
    sku: "",
    track_inventory: product.productType === "physical",
    requires_shipping: product.productType === "physical",
    taxable: true,
    featured: false,
    seo_title: "",
    seo_description: "",
    attributes: product.facts.filter((fact) => fact.label.trim() && fact.value.trim()).map((fact, index) => ({ key: `detail_${index + 1}`, label: fact.label.trim(), value: fact.value.trim() })),
    variants: product.options.length ? product.options.map((option, index) => stock(option.title.trim() || `Option ${index + 1}`, option.price ?? base, option.quantity)) : [stock("Default", base, product.quantity)],
  };
}
