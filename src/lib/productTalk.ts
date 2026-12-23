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
  offerPrice?: boolean; // the only price said was for several together ("three for ten dollars"), so the client is asked if that is the price of one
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
const words = `(?:an?\\s+(?:hundred|thousand|dozen)|${word})(?:(?:\\s+and\\s+|[\\s-]+)${word}){0,15}`; // bounded, so a very long run of number words stays quick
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

// "One forty nine" is 149 to one person and 1.49 to another, so a price said that way is asked for instead of guessed. "Six ninety nine" is 6.99.
const readMoney = (raw: string) => (/^(?:one|two)[\s-]+(?!hundred|thousand|dozen|and\b)/i.test(raw.trim()) ? null : readNumber(raw, true));

// Every number the words can be heard as, for checking somebody else's reading (src/lib/talkSorter.ts): "two twenty dollars" gives 2, 20, 2.20 and 220.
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
      const cents = readNumber(piece, true);
      add(value); add(cents);
      if (value === null && cents !== null && cents < 10) add(cents * 100);
      if (value !== null && value < 100) add(value / 100);
    }
  }
  for (const m of text.matchAll(new RegExp(`\\ba dollar(?:\\s+(?:and\\s+)?(${words}|${digits}))?`, "g"))) { const cents = m[1] ? readNumber(m[1]) : 0; add(1); if (cents !== null && cents < 100) add(1 + cents / 100); }
  if (/\b(?:a|one) quarter\b(?!\s+(?:of|inch|pound|cup|mile))/.test(text)) said.add(0.25);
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
const thought = "(?:(?:that|this) one(?:'s| is)|(?:those|these) are|it(?:'s|s| is| has| comes| costs?| smells| burns| weighs| was| used| takes)|they(?:'re| are| come| cost| have| smell)|(?:the )?price (?:is|of|will)|priced at|costs?|i have|i've|we have|we've|comes? in|available in|made (?:of|from|with|out)|(?:the )?category|used to be|sells? for|quantity|put (?:it|them|this))\\b";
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

// ---------------------------------------------------------------- changed minds and small sayings
const change = "(?:no|nope|wait|sorry|actually|scratch that|i mean|i meant|or rather|make (?:that|it)|let's (?:say|do|make it))";
// "Forty dollars, no wait, forty five" is 45: the number that was taken back goes. "A dollar fifty", "a couple left" and "half a dozen" become plain numbers.
function settle(raw: string): string {
  let text = raw;
  for (let i = 0; i < 4; i += 1) { const next = settleOnce(text); if (next === text) break; text = next; } // "sixty, no, seventy, no wait, sixty five"
  return text;
}
function settleOnce(text: string): string {
  return text
    .replace(/\b(?:what's it called|what do you call it|how do (?:i|you) say (?:it|this)|let me (?:think|see)|hold on|you know)\b,?\s*/gi, "")
    .replace(new RegExp(`(\\$\\s?)?(${num})(\\s*(?:dollars?|bucks?))?(?:\\s+(?:a|per)\\s+[a-z]+|\\s+each)?[\\s,.–-]+(?:${change}[\\s,.–-]+)+(?:it's\\s+|for\\s+)?(\\$\\s?)?(${num})(\\s*(?:dollars?|bucks?))?`, "gi"),
      (whole, sign1, _old, unit1, sign2, value, unit2, at: number) => ((sign2 || unit2) && !sign1 && !unit1 && !/\b(?:for|it's|is|at|costs?|they're)\s*$/i.test(text.slice(Math.max(0, at - 12), at)) ? whole : `${sign2 ?? ""}${value}${unit2 ?? (sign2 ? "" : sign1 || unit1 ? " dollars" : "")}`))
    .replace(new RegExp(`\\ba dollar\\s+(?:and\\s+)?(${num})(?:\\s*cents?)?`, "gi"), (whole, cents) => { const value = readNumber(cents); return value !== null && value > 0 && value < 100 ? `$1.${String(value).padStart(2, "0")}` : whole; })
    .replace(/\b(for|is|are|'s|'re|costs?) a dollar\b/gi, "$1 $$1")
    .replace(/\b(?:an?|the)\s+[\w-]+[\s,]+(?:no|sorry|i mean)(?:[\s,]+(?:no|wait|sorry|i mean|actually|make it))*[\s,]+(?=(?:an?|the)\s)/gi, "") // "a blue, no, a green bowl"
    .replace(/\bhalf (?:a )?dozen\b/gi, "six")
    .replace(/\ba couple(?: of)?(?=\s+(?:left|them|those|these|in stock|more)\b)/gi, "two");
}

// ---------------------------------------------------------------- prices
// What the client paid or spent is their own business: never the price, and never in the description either.
export const ownCost = "(?:costs? (?:me|us)|(?:i|we)(?:'ve)? (?:spent|spend|paid|pay))";
type Price = Span & { value: number; was: boolean; sale: boolean; bundle: boolean; keep: boolean; labels: string[]; labelStart: number };
const size = `(?:extra[\\s-]?(?:small|large)|x[\\s-]?(?:small|large)|small|medium|large|x{1,3}l|(?:${digits}|${words})[\\s-]?(?:oz|ounces?|ml|lbs?|pounds?|inch(?:es)?|gallons?|liters?|grams?|packs?|count))`;
const notMoney = "(?!\\s*(?:%|percent|oz\\b|ounces?|ml\\b|lbs?\\b|pounds?|inch|feet|ft\\b|hours?|hrs?\\b|minutes?|days?|weeks?|people|persons?|grams?|gallons?|liters?|packs?\\b|of (?:them|these|those)|in stock|left\\b|available))";
const holder = "(?:packs?|pairs?|jars?|box(?:es)?|bottles?|bars?|sets?|bags?|tins?|cans?|rolls?|copies|sheets?)";
function findPrices(text: string): Price[] {
  const prices: Price[] = [];
  const add = (start: number, end: number, value: number | null) => {
    if (value === null || value < 0 || value > maxPrice || overlaps(prices, start, end)) return;
    const before = text.slice(Math.max(0, start - 60), start);
    if (/(?:shipping|delivery|deposit|tax)(?:\s+(?:is|costs?|for|of|fee|will be))*\s*:?\s*$/i.test(before) || /^\s*(?:(?:for|in|of)\s+)?(?:shipping|delivery|deposit|tax)\b/i.test(text.slice(end, end + 30))) return;
    const was = /(?:\bwas|\bwere|used to be|used to (?:cost|sell for)|originally|normally|usually|regular(?:ly)?(?: price)?|compare at|instead of|(?:down|reduced|dropped) from|retails?(?: price)?(?: for| at)?)(?:\s+(?:it's|it is|it was|they're|is))?\s*:?\s*$/i.test(before);
    if (new RegExp(`${ownCost}(?:\\s+(?:about|around|like))?\\s*$`, "i").test(before) || /^\s*to make\b/i.test(text.slice(end, end + 12))) return;
    const sale = /\b(?:on sale(?:\s+(?:now|right now|today))?\s+(?:for|at)|sale price(?:\s+(?:is|of))?|(?:marked down|reduced|dropped) to)(?:\s+(?:just|only))?\s*:?\s*$/i.test(before);
    // "From sixty to a hundred and fifty dollars" is not one price: it stays in the description and the price is asked for.
    const lowered = /\b(?:down|reduced|dropped)\s+from\b/i.test(before);
    if (!lowered && (new RegExp(`\\b(?:from|between)\\s+\\$?(?:${num})\\s*(?:dollars?|bucks?)?\\s*(?:to|and|-)\\s+$`, "i").test(before) || (/\b(?:from|between)\s+$/i.test(before) && new RegExp(`^\\s*(?:to|and|-)\\s*\\$?(?:${num})`, "i").test(text.slice(end, end + 40))))) return;
    const bundle = new RegExp(`(?<![\\w.])(?:${num})\\s+for\\s*$`, "i").test(before); // "three for ten dollars" is an offer, not the price of one
    // "it's", "we sell it for" and the like belong to the price and go with it.
    const lead = before.match(/(?:(?<![\w'])(?:and|but|so|or|then|it's|it is|they're|they are|(?:that|this) one(?:'s| is)|(?:those|these) are|it costs?|they cost|costs?|(?:the )?price (?:is|will be|should be)|priced at|(?:(?:i|we|it|they) )?(?:(?:want to|wanna|would like to|usually) )?(?:sells?|selling|goes?|going) (?:(?:it|them|these|those) )?(?:for|at)|on sale for|for|now|only|just|like|about|around|i think|maybe)\s+)+$/i)?.[0].length ?? 0;
    // "The small is ten dollars", "small, medium and large are twenty five dollars", "twenty dollars for the small".
    const ahead = before.match(new RegExp(`(?<![\\w])(${size}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)(?:the\\s+)?${size})*)(?:\\s+(?:ones?|sizes?|${holder}))?(?:'s)?\\s*(?:is|are|for|at|costs?|goes for|sells for|:|=|-)?\\s*$`, "i"));
    const label = ahead?.[1] ?? text.slice(end, end + 45).match(new RegExp(`^\\s*(?:each\\s+)?for\\s+(?:the|an?)\\s+(${size})(?![\\w])`, "i"))?.[1] ?? "";
    // "Each", "a bag", "plus tax" go with the price. "An hour" matters to the shopper, so that sentence stays whole.
    const after = text.slice(end, end + 30);
    const keep = /^\s*(?:an?|per|\/)\s*(?:hour|day|night|week|month|session|person|visit|class|lesson)\b/i.test(after);
    const tail = after.match(new RegExp(`^(?:\\s+(?:each|apiece|a piece|(?:a|per) (?:piece|loaf|dozen|bunch|${holder})(?!\\w)|too|as well|plus tax))+`, "i"))?.[0].length ?? 0;
    prices.push({ start: bundle ? start : start - lead, end: bundle ? end : end + tail, keep, value: Math.round(value * 100) / 100, was, sale, bundle, labels: all(`(?<![\\w])${size}(?![\\w])`, label).map((m) => m[0].toLowerCase()), labelStart: ahead?.index !== undefined ? start - before.length + ahead.index : start });
  };
  for (const m of all(`\\$\\s?(${digits})`, text)) add(m.index, m.index + m[0].length, readNumber(m[1], true));
  for (const m of all(`(${num})\\s*(?:dollars?|bucks?|usd)\\b(?:\\s*(?:and\\s+)?(${num})\\s*cents?\\b)?`, text)) {
    const whole = readMoney(m[1]);
    const cents = m[2] ? readNumber(m[2]) : 0;
    add(m.index, m.index + m[0].length, whole === null || cents === null || cents > 99 ? null : whole + cents / 100);
  }
  for (const m of all(`(${num})\\s*cents?\\b`, text)) { const cents = readNumber(m[1]); add(m.index, m.index + m[0].length, cents === null ? null : cents / 100); }
  for (const m of all(`(\\b(?:price(?:d)?(?:\\s+(?:is|at|of|it at|will be|should be))*|costs?|sells? (?:it |them )?for|selling (?:it |them )?for|going for|used to be|regularly|originally|now (?:it's |only |just )?|it's now|on sale (?:now )?(?:for|at) (?:just |only )?|sale price (?:is )?|(?:marked down|reduced) to )\\s*[:=]?\\s*)(${num})${notMoney}`, text)) add(m.index + m[1].length, m.index + m[0].length, readMoney(m[2]));
  for (const m of all(`(\\bwas\\s+)(${num})(?=\\s*(?:,|but|and|so)?\\s*now\\b)`, text)) add(m.index + m[1].length, m.index + m[0].length, readMoney(m[2]));
  for (const m of all(`((?<![\\w])${size}(?:\\s+(?:ones?|${holder}))?(?:\\s+(?:is|are)|'s)\\s+)(${num})(?=\\s*(?:$|[.,;!?\\n]|(?:and|but)\\s|(?:i|we)\\b))`, text)) add(m.index + m[1].length, m.index + m[0].length, readMoney(m[2]));
  // "Hot pickle jar six seventy five": two numbers in a row that only make sense as dollars and cents. "From nineteen ninety five" is a year.
  if (!prices.some((price) => !price.was)) for (const m of all(`(${words})(?=\\s*(?:$|[.,;!?\\n]|each\\b|(?:i|we|and)\\s))`, text)) {
    const value = readMoney(m[1]);
    const cents = Math.round((value ?? 0) * 100) % 100;
    if (value !== null && readNumber(m[1]) === null && Math.floor(value) !== 20 && (cents % 5 === 0 || cents % 10 >= 8) && !/\b(?:from|in|since|year|circa|size|sizes|ages?)\s+$/i.test(text.slice(0, m.index))) add(m.index, m.index + m[0].length, value);
  }
  // "It's eight fifty", "those are twenty two": a bare number, only when that is the whole thought and no clearer price was said.
  if (!prices.some((price) => !price.was)) for (const m of all(`(\\b(?:it's|it is|they're|they are|(?:that|this) one(?:'s| is)|(?:those|these) are|now)\\s+(?:like |about |only |just )?)(${num})(?=\\s*(?:$|[.,;!?\\n]|each\\b|(?:and|but|so)\\s|(?:i|we|it|they|with|plus|comes?)\\b))`, text)) add(m.index + m[1].length, m.index + m[0].length, readMoney(m[2]));
  return prices.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------- how many there are
function findQuantity(text: string, prices: Span[]): { value: number | null; each: boolean; spans: Span[] } {
  const patterns: Array<[string, boolean]> = [
    [`(?:(?:i|we)(?:'ve| have)?(?: got)?\\s+)?(?:about |around |only |exactly )?(${num})\\s+of each(?: (?:size|color|colour|kind|one|scent|flavor))?`, true],
    [`(?:i|we)(?:\\s+(?:only|still|just))?(?:'ve(?: got)?| have(?: got)?| got)\\s+(?:about |around |like |only |exactly |maybe )*(${num})(?=\\s*(?:${holder}\\b|of (?:them|these|those|it|the \\w+)|in stock|(?:here |back )?(?:in|at) (?:the|my|our) (?:shop|store|studio|garage)|left|available|on hand|ready|right now|total|units?|pieces?|[.,;!?\\n]|$|and\\b))(?:\\s+(?:${holder}|of (?:them|these|those|it|the \\w+)|in stock|(?:in|at) (?:the|my|our) (?:shop|store|studio|garage)|left|available|on hand|ready|right now|total|units?|pieces?))*`, false],
    [`(?:there(?:'s| are| is)\\s+)?(?:about |around |only )?(${num})\\s*(?:of them\\s*|${holder}\\s*)?(?:in stock|on hand|available|left)\\b`, false],
    [`(?:quantity|qty|in stock|on hand|inventory|stock)\\s*(?:is|of|:|=)?\\s*(${num})`, false],
  ];
  patterns.push([`(?:i|we)\\s+(?:only|just)\\s+(?:made|printed|have|got)\\s+(${num})(?=\\s*(?:$|[.,;!?\\n]))`, false]);
  // "I have twelve wooden spoons, they're eight dollars each": only as the very first words.
  patterns.push([`^\\W*(?:(?:okay|ok|so|and|alright)\\s+)*(?:i|we)(?:'ve got| have| got)\\s+(${num})${notMoney}(?=(?:\\s+[\\w'-]+){1,5}?(?:\\s*(?:$|[.,;!?\\n])|\\s+(?:they're|they are|it's|for|at|that are|priced)\\b))(?!\\s+(?:of|kinds?|types?|products?|items?|things?|different)\\b)`, false]);
  patterns.push([`there(?:'s| is| are)\\s+(?:only|just)\\s+(${num})(?=\\s*(?:$|[.,;!?\\n]))`, false]);
  for (const [pattern, each] of patterns) for (const m of all(pattern, text)) {
    const value = readNumber(m[1]);
    if (value === null || !Number.isInteger(value) || value > maxQuantity || overlaps(prices, m.index, m.index + m[0].length)) continue;
    return { value, each, spans: [{ start: m.index, end: m.index + m[0].length }] };
  }
  // "I have fifty prints" counts when prints were mentioned before; "I have two kids" does not.
  for (const m of all(`(?:i|we)(?:'ve got| have| got)\\s+(?:about |around |only )?(${num})\\s+([a-z]{3,}?)s?(?=\\s*(?:$|[.,;!?\\n]))`, text)) {
    const value = readNumber(m[1]);
    if (value !== null && Number.isInteger(value) && value <= maxQuantity && !overlaps(prices, m.index, m.index + m[0].length) && text.slice(0, m.index).toLowerCase().includes(m[2].toLowerCase())) return { value, each: false, spans: [{ start: m.index, end: m.index + m[0].length }] };
  }
  const gone = text.match(/\b(?:sold out|out of stock)\b/i);
  return gone ? { value: 0, each: true, spans: [{ start: gone.index ?? 0, end: (gone.index ?? 0) + gone[0].length }] } : { value: null, each: false, spans: [] };
}

// ---------------------------------------------------------------- choices, facts, category, name
const simpleChoices = new Set("black white red blue green yellow orange purple pink brown gray grey gold silver navy teal beige tan cream small medium large xs xl xxl xxxl".split(" "));
const letter = "(?:extra[\\s-]?(?:small|large)|small|medium|large|xs|s|m|l|x{1,3}l|[2-5]xl)";
function findChoices(text: string): { titles: string[]; also: string[]; span: Span | null } {
  const said = findListed(text);
  // "Sizes small medium large", "S M L XL". Colors said next to it are kept as a detail, because one product has one list of choices here.
  const run = text.match(new RegExp(`(?<![\\w'])(?:sizes?:?\\s+)?${letter}(?:(?:\\s*[,/]\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${letter}){2,}(?![\\w'])`, "i"));
  if (!run || run.index === undefined || said.titles.length > 2 && !said.span) return { ...said, also: [] };
  const titles = [...new Set(all(`(?<![\\w'])${letter}(?![\\w'])`, run[0]).map((m) => (m[0].length < 4 ? m[0].toUpperCase() : capital(m[0].toLowerCase()))))];
  const same = said.titles.every((title) => titles.some((known) => known.toLowerCase() === title.toLowerCase()));
  return { titles, also: same ? [] : said.titles, span: { start: Math.min(run.index, said.span?.start ?? run.index), end: Math.max(run.index + run[0].length, said.span?.end ?? 0) } };
}
function findListed(text: string): { titles: string[]; span: Span | null } {
  const m = text.match(new RegExp(`\\b(?:comes? in|available in|choose from|(?:colou?rs|sizes|scents|flavou?rs) (?:are|is))\\s*:?\\s*([^.!?;\\n]+)`, "i"));
  if (!m || m.index === undefined) return { titles: [], span: null };
  const stop = m[1].search(new RegExp(`,?\\s+(?:and\\s+)?${thought}`, "i"));
  const sizes = m[1].search(/\s+(?:in )?sizes?\s/i);
  const list = m[1].slice(0, Math.min(stop > 0 ? stop : m[1].length, sizes > 0 ? sizes : m[1].length));
  const titles = list.split(/,|\band\b|\bor\b|&/i).flatMap((part) => {
    const item = tidy(part).replace(/^(?:the|sizes?|colou?rs?|scents?|flavou?rs?)\s+/i, "").replace(/\s+(?:sizes?|colou?rs?|scents?|flavou?rs?)$/i, "");
    const bits = item.split(" ");
    return bits.length > 1 && bits.every((bit) => simpleChoices.has(bit.toLowerCase())) ? bits : [item];
  }).filter(Boolean);
  const good = titles.length >= 2 && titles.length <= limits.options && titles.every((title) => title.split(" ").length <= 3 && !/^(?:an?|its?|my|our|your)\b/i.test(title) && !/\$|\bdollars?\b|\bbucks\b/i.test(title));
  return good ? { titles: [...new Set(titles.map((title) => capital(title.toLowerCase())))], span: { start: m.index, end: m.index + m[0].length - m[1].length + list.length } } : { titles: [], span: null };
}

// "Three smalls, five mediums and two larges".
function findCounts(text: string, prices: Span[]): { counts: Array<{ title: string; quantity: number }>; spans: Span[] } {
  const found = all(`(${num})\\s+(extra[\\s-]?(?:small|large)|small|medium|large|x{1,3}l)s?(?![\\w])`, text).filter((m) => !overlaps(prices, m.index, m.index + m[0].length));
  const counts = found.map((m) => ({ title: m[2].toLowerCase(), quantity: readNumber(m[1]) })).filter((item): item is { title: string; quantity: number } => item.quantity !== null && Number.isInteger(item.quantity) && item.quantity <= maxQuantity);
  return counts.length >= 2 && new Set(counts.map((item) => item.title)).size === counts.length ? { counts, spans: found.map((m) => ({ start: m.index, end: m.index + m[0].length })) } : { counts: [], spans: [] };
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
    ?? text.match(/\bput (?:it|them|this|these) under\s+(?:the\s+|my\s+)?((?:(?!(?:and|it|the|price|i|we)\b)[\w'&-]+[ \t]*){1,3})/i)
    ?? text.match(/\b(?:the )?category\s*(?:is|:|=|should be|called|would be)\s*((?:(?!(?:and|it|the|price|i|we)\b)[\w'&-]+[ \t]*){1,3})/i);
  const value = tidy(m?.[1] ?? "");
  return m && m.index !== undefined && value ? { value: capital(cut(value, limits.category)), span: { start: m.index, end: m.index + m[0].length } } : { value: "", span: null };
}

const leadIn = /^(?:okay|ok|alright|all right|so|well|and|then|now|um+|uh+|this one is|this is|that is|that's|there's|there is|it is|it's|its|is|like|really|don't forget|oh|yeah|hey|(?:the )?thing is|i want to (?:add|sell)|i want|i'd like to add|i would like to add|i have|i've got|we have|we've got|we sell|i sell|let's add|let's do|add|here is|here's|this|these|first|next)(?:\s+|\s*[:,-]\s*)/i;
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
    let name = raw.replace(/^same(?: thing| one)?\s+(?:but |just )*(?:in |with )?/i, "").split(/\s+same\s+(?:price|size|smell|thing|one|deal)\b/i)[0].split(/[,:]|\s[–-]\s|\s+(?:that|which|that's|with (?:them|it)|i|we|i'm|haven't|burns?|weighs?|smells?|takes?|measures?)\s/i)[0].replace(new RegExp(`(?<=\\w)\\s+(?:${num})\\s*(?:oz|ounces?|ml|grams?|lbs?|pounds?|for)?\\s*$`, "i"), (tail) => (/\d\s*$|for\s*$|z\s*$|[a-z]*(?:ounce|ml|gram|lb|pound)s?\s*$/i.test(tail) && !/^\s+\d+\s*$/.test(tail) ? "" : tail)).replace(/(?:\s+(?:for|is|are|at|and|but|costs?|priced|with|the|a|or|was|were|marked down|reduced|all|normally|usually|originally|regularly|starts?(?: at)?|starting(?: at)?|runs?(?: from)?|from|on sale))+\s*$/i, "");
    if (name.trim().split(/\s+/).length > maxWords) name = name.split(/\s+(?:with|made|for|from|in)\s/i)[0];
    return capital(tidy(name.trim().split(/\s+/).slice(0, 10).join(" ")).replace(/[\s,.;:/–-]+$/, "").replace(/^(.{4,}?)\s+(?:the|this|these)\s+\1\b.*$/i, "$1")).slice(0, limits.name);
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
  // "So I make jewelry and I wanna put up the silver moon necklace".
  const wish = parts[0]?.text.match(/\b(?:put up|add|sell|list|post|make)\s+(?:the|an?|my|our|some|these)\s+(.+)/i);
  if (wish?.index !== undefined && /^\W*(?:(?:okay|ok|so|hey|alright|and|well)\W+)*(?:i|we|i'm|we're|let's)\b/i.test(parts[0].text)) {
    const offset = parts[0].start + wish.index + wish[0].length - wish[1].length;
    const name = clean(stopAt(wish[1], offset), 6);
    if (name) return { name, clauseStart: -1, used: { start: parts[0].start, end: offset + name.length } };
  }
  // A first bit without a real word ("okay so") is skipped, unless something was already read from it.
  const first = parts.slice(0, 3).find((part, index) => index === parts.length - 1 || overlaps(taken, part.start, part.end) || !/^(?:\W*(?:okay|ok|alright|so|and|now)\s+)*for (?:the|my|our)\s+[\w' ]+$/i.test(part.text) && (stripLeadIn(part.text).toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).some((token) => !filler.has(token)));
  if (!first) return { name: "", clauseStart: -1, used: null };
  let raw = stripLeadIn(first.text);
  let offset = first.start + first.text.length - raw.length;
  // "$15 beaded keychain", "a five dollar grab bag": the name starts after the price.
  const early = taken.find((span) => span.start <= offset && span.end > offset && span.end <= first.end);
  if (early) { raw = stripLeadIn(text.slice(early.end, first.end)); offset = first.end - raw.length; }
  const name = clean(stopAt(raw, offset), 6);
  return (name.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).some((token) => !filler.has(token)) && !/^(?:product|item)s?$/i.test(name) && !new RegExp(`^(?:${thought})`, "i").test(name) ? { name, clauseStart: first.start, used: null } : { name: "", clauseStart: -1, used: null };
}

// ---------------------------------------------------------------- one product
const filler = new Set("were marked reduced all alright that one's those bunch plenty loaf pair pairs pack packs piece loads few think know same or starts run runs or in shop store dollar dollars bucks actually no wait sorry really oh yeah a an and are at be about around but cost costs each exactly for from get go going got hand have i i've i'm in is it it's its just left like make me my now of okay on one ones only or price priced pricing quantity right sale sell selling sells size sizes small medium large extra so sold stock the them these they they're this those to total um uh used was we we've will with available there there's that that's ready want category put under regular regularly normally originally usually instead down called named name product item out units pieces".split(" "));
function readProduct(raw: string): TalkedProduct {
  const text = settle(raw);
  const prices = findPrices(text);
  // "Costs 60 but on sale for 40": 40 is the price and 60 is the old one. Prices of a size or an offer are left alone.
  const saleAt = prices.find((price) => price.sale && !price.was && !price.bundle && !price.labels.length);
  if (saleAt) for (const price of prices) if (price.value > saleAt.value && !price.bundle && !price.labels.length) price.was = true;
  const quantity = findQuantity(text, prices);
  const category = findCategory(text);
  const choices = findChoices(text);
  const single = prices.filter((price) => !price.was && !price.bundle);
  const now = single.length ? single : prices.filter((price) => !price.was);
  const priced = now.filter((price) => price.labels.length).flatMap((price) => price.labels.map((title) => ({ title, price: price.value })));
  const labels = new Set(priced.map((price) => price.title));
  const perSize = labels.size >= 2 && labels.size === priced.length;
  const { counts, spans: countSpans } = findCounts(text, prices);

  const options: TalkedOption[] = perSize
    ? priced.map((item) => ({ title: capital(item.title), price: item.price, quantity: counts.find((count) => count.title === item.title)?.quantity ?? null }))
    : counts.length ? counts.map((count) => ({ title: capital(count.title), price: null, quantity: count.quantity }))
    : choices.titles.map((title) => ({ title, price: null, quantity: null }));
  if (quantity.each) for (const option of options) option.quantity = quantity.value;
  const facts = findFacts(text);
  if (options.length && !perSize && !counts.length && choices.also.length) facts.push({ label: "Choices", value: choices.also.join(", ") });
  if (perSize && choices.titles.length) facts.push({ label: "Choices", value: choices.titles.join(", ") });

  const price = perSize ? priced[0].price : now[0]?.value ?? null;
  const before = prices.find((item) => item.was)?.value ?? null;
  const spans: Span[] = [...prices.filter((item) => !item.bundle && !item.keep).map((item) => ({ start: perSize ? item.labelStart : item.start, end: item.end })), ...quantity.spans, ...(category.span ? [category.span] : []), ...countSpans, ...(options.length && !perSize && !counts.length && choices.span ? [choices.span] : [])];
  for (const m of all("(?:,?\\s*(?:and|but)\\s+)?(?:it's\\s+|for\\s+)?(?:the\\s+)?same price(?:\\s+(?:as \\w+|but|and))*|(?:and\\s+|but\\s+)?(?:i|we)\\s+(?:don't know|haven't decided|haven't figured out|(?:am|are|'m) not sure)(?:\\s+(?:about|on|what|of))*\\s+(?:the|a|its)?\\s*price(?:\\s+yet)?|(?:and\\s+)?(?:i|we)'ll figure (?:it|that) out|haven't decided (?:on )?(?:the|a) price(?:\\s+yet)?", text)) spans.push({ start: m.index, end: m.index + m[0].length });
  const found = findName(text, [...spans, ...prices]);
  const taken = found.used ? [...spans, found.used] : spans;

  // The description keeps the client's own words, without the parts that only said the price, the count, the category or the name.
  const lines: string[] = [];
  for (const part of clauses(text)) {
    if (new RegExp(`\\b${ownCost}\\b`, "i").test(part.text)) continue;
    let rest = "";
    for (let i = part.start; i < part.end; i += 1) rest += overlaps(taken, i, i + 1) ? " " : text[i];
    const shown = part.start === found.clauseStart ? stripLeadIn(rest) : rest;
    const said = (part.start === found.clauseStart ? shown.toLowerCase().replace(found.name.toLowerCase(), " ") : shown.toLowerCase()).match(/[\p{L}\p{N}']+/gu) ?? [];
    if (!said.some((token) => !filler.has(token))) continue;
    // A sentence with a price in the middle would read broken without it, so it stays whole; loose joining words at its ends go.
    const joiners = "and|but|then|so|or|oh|yeah|the|a|an|i think|like|for|is|are|at|costs?|only|just|it's|we sell (?:it|them) for";
    const whole = overlaps(taken, part.start, part.end) && !/^\s*$/.test(rest) ? rest.replace(new RegExp(`(?:[\\s,]+(?:${joiners}))+\\s*$`, "i"), "").replace(/^\s*(?:each\s+)?(?:(?:or|and|but|so)\s+)+/i, "") : shown.replace(/(?:[\s,]+(?:and|but|then|so|oh|yeah))+\s*$/i, "");
    lines.push(sentence(part.start === found.clauseStart ? stripLeadIn(whole) : whole.replace(/^[\s,]*(?:and|so|but|then)\s+/i, "")));
  }
  const description = cut(lines.filter(Boolean).join(" "), limits.description);
  return {
    name: found.name,
    shortDescription: cut(lines.filter(Boolean)[0] ?? "", limits.short),
    description,
    productType: /\b(?:digital (?:download|product|file)|e-?book|downloadable)\b/i.test(text) ? "digital" : /\b(?:it's|it is|this is|that's) a service\b/i.test(text) ? "service" : "physical",
    price,
    compareAt: before !== null && (price === null || before > price) ? before : null,
    quantity: options.length ? null : quantity.value,
    category: category.value,
    facts: facts.slice(0, limits.facts),
    options: options.slice(0, limits.options),
    severalPrices: !perSize && new Set(now.map((item) => item.value)).size > 1,
    ...(!perSize && now[0]?.bundle ? { offerPrice: true } : {}),
  };
}

// ---------------------------------------------------------------- several products in one go
const place = `(?:\\d{1,3}|(?:${Object.keys(tens).join("|")})(?:[\\s-]+(?:${Object.keys(small).slice(1, 10).join("|")}))?|${Object.keys(small).slice(1).sort((a, b) => b.length - a.length).join("|")})`;
const soundsLike: Record<string, number> = { won: 1, to: 2, too: 2, tree: 3, for: 4, ate: 8 }; // how "product two" is sometimes written down by dictation
// "Number one dog collar, number two dog leash": only when it really counts up from one.
function counted(text: string): Span[] {
  const marks: Span[] = [];
  for (const m of all(`(?:\\bnumber\\s+|#\\s?)(${place})(?![\\w])\\s*(?:is|'s)?[\\s:,.–-]*`, text)) if (readNumber(m[1]) === marks.length + 1) marks.push({ start: m.index, end: m.index + m[0].length });
  return marks.length >= 2 ? marks : [];
}

// "... and then there's the star earrings, those are twenty two": without any "product two". Cut only where both sides have a price of their own.
const goesOn = `[\\s,.]+(?:(?:and|oh|yeah|um|so)[\\s,]+)*(?:(?:then|also)\\s+(?:there(?:'s| is| are)|(?:i|we)(?:'ve got| have| also have))\\s+(?=(?:the|an?|this|these|some|my|our)\\b)|(?:then|also)\\s+(?=(?:the|an?|some|my|our)\\b)|don't forget(?: about)?\\s+(?=(?:the|my|our)\\b)|another one\\s+(?=(?:called|named|is)\\b)|(?=(?:the|my|our)\\s+(?:(?!(?:price|cost|shipping|delivery|deposit|size|one|ones|other|total|rest|${size})\\b)[\\w'-]+\\s+){1,4}(?:is|are)\\s+(?:\\$|(?:${num})\\s*(?:dollars?|bucks?)\\b)))`;
function cutWhereItGoesOn(chunk: string): string[] {
  const marks = all(goesOn, chunk);
  if (!marks.length) return [chunk];
  const edges = [{ start: 0, cut: 0 }, ...marks.map((m) => ({ start: m.index + m[0].length, cut: m.index }))];
  const priced = edges.map((edge, index) => hasPrice(chunk.slice(edge.start, edges[index + 1]?.cut ?? chunk.length)));
  const parts: string[] = [];
  let start = 0;
  let seen = priced[0];
  for (let i = 1; i < edges.length; i += 1) {
    if (seen && i <= priced.lastIndexOf(true)) { parts.push(chunk.slice(start, edges[i].cut)); start = edges[i].start; seen = false; }
    seen = seen || priced[i];
  }
  return [...parts, chunk.slice(start)];
}
const hasPrice = (text: string) => findPrices(settle(text)).some((price) => !price.was);

function pieces(text: string): { chunks: string[]; before: string } {
  const marks: Span[] = [];
  let last = 0;
  for (const m of all(`\\b(?:(?:product|item)\\s+(?:number\\s+|#\\s*)?(${place}|won|too?|tree|for|ate)(?![\\w]|\\s+of\\b)|(?:and\\s+)?(?:then\\s+)?(?:(?:the|my)\\s+)?(?:next|last|another|first|second|third|fourth|fifth|new)\\s+(?:product|item)|(?:and\\s+)?(?:then\\s+)?(?:the\\s+)?(?:next one|(?:first|second|third|fourth|fifth|last) one(?=\\s+is\\b|'s)))\\s*(?:is|'s|will be|would be)?[\\s:,.–-]*`, text)) {
    if (m[1]) {
      const heard = soundsLike[m[1].toLowerCase()];
      const value = heard ?? readNumber(m[1]);
      if (value === null || (heard !== undefined && heard !== last + 1) || value <= last || value > 200) continue;
      last = value;
    } else last += 1;
    marks.push({ start: m.index, end: m.index + m[0].length });
  }
  if (marks.length) {
    const before = text.slice(0, marks[0].start);
    const chunks = marks.map((mark, index) => text.slice(mark.end, marks[index + 1]?.start ?? text.length));
    // "A tray for seventy dollars, then another product ...": what came before the first marker is a product too when it has a price.
    return (findPrices(before).length ? { before: "", chunks: [before, ...chunks] } : { before, chunks });
  }
  const list = /^\s*(?:\d{1,3}[.)]|[-*•])\s/m.test(text) ? [] : counted(text);
  if (list.length) return { before: text.slice(0, list[0].start), chunks: list.map((mark, index) => text.slice(mark.end, list[index + 1]?.start ?? text.length)) };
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
  const text = String(input ?? "").replace(/\r\n?/g, "\n").replace(/[’‘]/g, "'").replace(/\p{Cf}/gu, "").slice(0, maxTalkLength).replace(/<[^<>\n]{0,200}>/g, " ").replace(/[<>]/g, " ").replace(/\b(?:um+|uh+|erm+)\b,?\s*/gi, "");
  if (text.length > 20 && /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text)) return productsFromTalk(text.toLowerCase()); // caps lock
  if (!/[\p{L}\p{N}]/u.test(text)) return { products: [], leftover: "", tooMany: false };
  const { chunks, before } = pieces(text);
  const useful = chunks.flatMap(cutWhereItGoesOn).filter((chunk) => /[\p{L}\p{N}]/u.test(chunk));
  const opening = (before.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).filter((token) => !filler.has(token));
  const over = useful.slice(maxTalkProducts);
  const products = useful.slice(0, maxTalkProducts).map(readProduct);
  // "The same thing but in lavender, same price": the price was said, one product earlier.
  products.forEach((product, index) => {
    if (index && product.price === null && /\bsame price\b/i.test(useful[index])) product.price = products[index - 1].price;
  });
  return {
    products,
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
