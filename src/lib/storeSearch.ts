// "Say or type what you're looking for": finds the products that match a shopper's own words, and the ones that come close (typos, similar words,
// descriptions, a price said in the sentence). Pure logic on the products the page already has: no network, no AI, so a search costs nothing.
// exact = every word that matters is really in the product. close = a good guess; the page always labels it as one.
import { priceSummary, productInStock, saleInfo, type StoreProduct } from "./storeCatalog.ts";
import { readSpanish, sharedTranslations, soundsSpanish, spanishFillers, spanishSingular, translations } from "./storeSearchSpanish.ts";
import { isListed, kindsOf, similarWords } from "./storeSearchWords.ts";

export const maxQuery = 120; // long enough for a spoken sentence
export const maxClose = 12;
export type StoreRequest = { words: string[]; min: number | null; max: number | null; onSale: boolean; inStock: boolean; cheapFirst: boolean; browse: boolean; without: string[] };
export type StoreMatches = { exact: StoreProduct[]; close: StoreProduct[]; request: StoreRequest; relaxed: boolean };

// Lower case, accents removed, so "creme" finds "Crème".
export const fold = (value: string): string => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['\u2019]/g, "");
const wordsOf = (value: string): string[] => fold(value).match(/[\p{L}\p{M}\p{N}]+/gu) || [];

// ---------- reading the sentence
const fillers = new Set(("i im id ill am is are was be we our us you u your me my the a an this that these those it its to of for with and or in on at from by as so if "
  + "looking look find search searching need needs want wants wanna get buy shop show give tell please can could would should do does have has got any some something anything someone "
  + "under over below above less more than like kind sort type thing things stuff maybe really very nice good great best perfect where what which who there here hi hey hello all every everything "
  + "un una el la los las de del para con por y o en que algo quiero busco necesito").split(" "));

const amount = "(?:([$\u20ac\u00a3])\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d{1,7})(\\.\\d{1,2})?\\s*(dollars?|bucks?|usd|euros?|eur|cad)?";
// Without a money sign or word, "under 12 oz" is a size. A bare number counts as a price only at the end or before a joining word.
const goesOn = "(?=\\s*(?:$|[,.;!?]|(?:and|or|for|please|with|in|on|that|which|but|to|from|para|con|y|o|en|por|que|pero|without)\\b))";
const number = (whole: string, cents = "") => Number(whole.replace(/,/g, "") + cents);
const pattern = (before: string) => new RegExp(`(?:^|\\s)${before}\\s*${amount}`, "u");
const between = new RegExp(`(?:^|\\s)(?:between|from)\\s*${amount}\\s*(?:and|to|-)\\s*${amount}`, "u");
const atMost = pattern("(?:under|below|less than|cheaper than|lower than|up to|at most|no more than|not more than|max|maximum)");
const atLeast = pattern("(?:over|above|more than|at least|starting at)");
const near = pattern("(?:around|about|for)?");

// Prices said in words, only where a price belongs ("under twenty five", "thirty dollars"), so "Dinner for Two" stays a name.
const units = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const said = `(?:an?\\s+hundred|${[...units].reverse().concat(tens, "hundred", "thousand").join("|")})(?:(?:[\\s-]+and)?[\\s-]+(?:${[...units].reverse().concat(tens, "hundred", "thousand").join("|")})\\b){0,6}`;
function sayNumber(words: string): string {
  let total = 0; let current = 0; let last = Infinity;
  for (const word of words.split(/[\s-]+/)) {
    if (word === "hundred") { current = (current || 1) * 100; last = 100; continue; }
    if (word === "thousand") { total += (current || 1) * 1000; current = 0; last = Infinity; continue; }
    const value = units.includes(word) ? units.indexOf(word) : tens.includes(word) ? (tens.indexOf(word) + 2) * 10 : -1;
    if (value < 0) continue; // "a", "and"
    if (last < 20 || (last < 100 && value > 9)) return words; // "five ten" is not one number
    current += value; last = value;
  }
  return String(total + current);
}
const priceWords = "under|below|less than|cheaper than|lower than|up to|at most|no more than|not more than|max|maximum|over|above|more than|at least|starting at|between|from";
const saidPrices: [RegExp, (...parts: string[]) => string][] = [
  [new RegExp(`\\b(between|from)\\s+(${said})\\s+(and|to)\\s+(${said})\\b`, "gu"), (_, lead, low, joint, high) => `${lead} ${sayNumber(low)} ${joint} ${sayNumber(high)}`],
  [new RegExp(`\\b(${priceWords})\\s+(${said})\\b`, "gu"), (_, lead, value) => `${lead} ${sayNumber(value)}`],
  [new RegExp(`\\b(${said})(?=\\s+(?:dollars?|bucks?|euros?)\\b)`, "gu"), (_, value) => sayNumber(value)],
];
// "Show me everything", "what do you have", "all your products": the whole store, not a word to look for.
const browsing = /^(?:(?:please|can|could|you|i|we|id|like|want|to|me|us|just|let|show|see|browse|view|list|look|at|give)\s+)*(?:everything(?: you (?:have|got|sell))?|all|(?:all\s+)?(?:of\s+)?(?:the|your)?\s*(?:products|items)|what (?:do )?you (?:have|got|sell))(?:\s+(?:please|here|in (?:the|your) (?:store|shop)))*$/;
// "Hoodie no black", "cookies without nuts". A number after it is a name ("No 5"), not a wish.
const unwanted = /(?:^|\s)(?:but\s+)?(?:no|not|without|except(?:\s+for)?|excluding)\s+(?:(?:any|the|a|an|in)\s+)?([\p{L}][\p{L}\p{M}]+)(?=[\s,.!?;]|$)/gu;
// Words that say why, not what: when nothing in the store carries them, the rest of the sentence still counts.
const looseWords = new Set(["gift", "present", "idea", "regalo", "obsequio", "detalle"]);
const spanishSmall = new Set(spanishFillers);

export function readRequest(query: string): StoreRequest {
  const typed = fold(query.slice(0, maxQuery));
  const spanish = soundsSpanish(typed);
  const small = (word: string) => fillers.has(word) || (spanish && spanishSmall.has(word));
  let text = readSpanish(typed);
  for (const [phrase, spoken] of saidPrices) text = text.replace(phrase, spoken as (...parts: string[]) => string);
  const request: StoreRequest = { words: [], min: null, max: null, onSale: false, inStock: false, cheapFirst: false, browse: false, without: [] };
  const isMoney = (match: RegExpExecArray, sign: number, word: number) => Boolean(match[sign] || match[word]) || new RegExp(`^${goesOn}`, "u").test(text.slice(match.index + match[0].length));
  const cut = (match: RegExpExecArray) => { text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`; };

  const range = between.exec(text);
  if (range && (range[1] || isMoney(range, 5, 8))) {
    const ends = [number(range[2], range[3]), number(range[6], range[7])];
    request.min = Math.min(...ends); request.max = Math.max(...ends); cut(range);
  }
  const most = atMost.exec(text);
  if (request.max === null && most && isMoney(most, 1, 4)) { request.max = number(most[2], most[3]); cut(most); }
  const least = atLeast.exec(text);
  if (request.min === null && least && isMoney(least, 1, 4)) { request.min = number(least[2], least[3]); cut(least); }
  const about = near.exec(text);
  if (request.min === null && request.max === null && about && (about[1] || about[4])) { // "a candle for 20 dollars" means about that much
    const price = number(about[2], about[3]);
    request.min = Math.floor(price * 0.75); request.max = Math.ceil(price * 1.25); cut(about);
  }
  const say = (phrase: RegExp) => { const found = phrase.test(text); if (found) text = text.replace(phrase, " "); return found; };
  request.onSale = say(/\bon sale\b|\bdiscounted\b/);
  request.inStock = say(/\bin stock\b/);
  request.cheapFirst = say(/\bnot (?:too|very|so|that) (?:expensive|pricey)\b|\b(?:cheap|cheapest|cheaper|inexpensive|affordable)\b/);

  text = text.replace(unwanted, (whole, word: string) => { if (small(word) || looseWords.has(word)) return whole; request.without.push(word); return " "; });
  request.browse = browsing.test(text.replace(/[^\p{L}\p{N}]+/gu, " ").trim());
  if (request.browse) return request;

  const all = wordsOf(text);
  const useful = all.filter((word) => !small(word));
  // A search made only of small words ("The One") is still a search, unless the sentence already said something else ("anything under $20").
  const more = request.min !== null || request.max !== null || request.onSale || request.inStock || request.cheapFirst || request.without.length > 0;
  request.words = [...new Set(useful.length || more ? useful : all)];
  return request;
}

// ---------- comparing words
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 4 && /(?:ch|sh|ss|x|z)es$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && /[^sui]s$/.test(word) ? word.slice(0, -1) : word;
}
const rootsOf = (word: string): string[] => { const spanish = spanishSingular(word); return spanish ? [stem(word), spanish] : [stem(word)]; };
// How a word sounds, roughly: "kandle" and "candle", "sented" and "scented", "vannila" and "vanilla" become the same.
const sound = (word: string): string => word.replace(/ph/g, "f").replace(/c(?=[eiy])/g, "s").replace(/[ck]+/g, "k").replace(/z/g, "s").replace(/(.)\1+/g, "$1");

// Letters added, missing, changed or swapped. Stops counting once it is past the limit.
export function typoDistance(a: string, b: string, limit = 2): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > limit) return limit + 1;
    before = last;
    last = row;
  }
  return last[b.length];
}
// 0 = not a likely typo, otherwise how sure we are. Short words are strict: "soap" is never read as "soup", nor "mug" as "rug".
function typoScore(typed: string, word: string): number {
  if (typed.length < 4 || word.length < 4 || /\d/.test(typed + word)) return 0;
  const a = sound(typed);
  const b = sound(word);
  if (a.length < 3) return 0; // "zzzz" has nothing left to compare
  if (a === b) return 0.7;
  if (a[0] !== b[0] && !(a[0] === b[1] && a[1] === b[0])) return 0; // people rarely miss the first letter
  const limit = typed.length >= 8 ? 2 : 1;
  const distance = typoDistance(a, b, limit);
  if (distance <= limit) return typed.length === 4 && a.length === b.length && [...a].sort().join("") !== [...b].sort().join("") ? 0 : distance === 1 ? 0.6 : 0.45;
  return typed.length >= 5 && b.length > a.length && typoDistance(a, b.slice(0, a.length), 1) <= 1 ? 0.45 : 0; // still typing: "vannil"
}
const sameFamily = (a: string, b: string): boolean => { // "scented" and "scent", "relaxing" and "relax"
  let shared = 0;
  while (shared < a.length && a[shared] === b[shared]) shared += 1;
  return shared >= 4 && (shared === Math.min(a.length, b.length) ? Math.abs(a.length - b.length) <= 3 : shared >= 5 && shared >= Math.max(a.length, b.length) * 0.7);
};

// ---------- the store's own words, worked out once per product list
type Index = { spanish: boolean; words: Map<string, string[]>; items: { product: StoreProduct; words: Map<string, number>; name: string }[] };
const indexes = new WeakMap<StoreProduct[], Index>();
function indexOf(products: StoreProduct[]): Index {
  const known = indexes.get(products);
  if (known) return known;
  const words = new Map<string, string[]>();
  const items = products.map((product) => {
    const own = new Map<string, number>();
    const put = (word: string, weight: number) => { if ((own.get(word) || 0) < weight) own.set(word, weight); if (!words.has(word)) words.set(word, rootsOf(word)); };
    const read = (text: string | null | undefined, weight: number, pairs = false) => {
      const list = wordsOf(text || "");
      list.forEach((word, i) => { put(word, weight); if (pairs && i > 0 && (list[i - 1] + word).length >= 5) put(list[i - 1] + word, weight * 0.8); }); // "T-shirt" also as "tshirt"
    };
    read(product.name, 5, true);
    read(product.category?.name, 3.5, true);
    for (const parent of product.category?.parents || []) read(parent.name, 2.5, true);
    for (const variant of product.variants || []) if (variant.title !== "Default") read(variant.title, 3);
    read(product.short_description, 2);
    read(product.description, 1);
    return { product, words: own, name: ` ${wordsOf(product.name).join(" ")} ` };
  });
  const inSpanish = products.filter((product) => soundsSpanish(fold(`${product.name} ${product.short_description || ""} ${product.description || ""}`))).length;
  const index = { spanish: inSpanish > products.length / 4, words, items };
  indexes.set(products, index);
  return index;
}

type Hit = { quality: number; exact: boolean };
function hitsFor(typed: string, index: Index): Map<string, Hit> {
  const hits = new Map<string, Hit>();
  const base = stem(typed);
  const bases = rootsOf(typed); // the word itself, and what it is when the plural is Spanish
  const inside = typed.length >= 3 || /[^a-z0-9]/.test(typed); // languages written without spaces need this for short words too
  const meets = (roots: string[], list: ReadonlySet<string>) => roots.some((root) => list.has(root));
  const named = new Set(bases);
  for (const [word, roots] of index.words) {
    if (word === typed || meets(roots, named)) hits.set(word, { quality: 1, exact: true });
    else if (word.startsWith(typed) || (base.length >= 3 && word.startsWith(base))) hits.set(word, { quality: 0.9, exact: true });
    else if (inside && word.includes(typed)) hits.set(word, { quality: 0.5, exact: true });
  }
  const found = hits.size > 0;
  const every = (lookup: (word: string) => ReadonlySet<string>): ReadonlySet<string> => (bases.length === 1 ? lookup(base) : new Set(bases.flatMap((word) => [...lookup(word)])));
  const alike = every(similarWords);
  const kinds = every(kindsOf);
  const wholeWord = [...hits.values()].some((hit) => hit.quality === 1);
  const spanish = wholeWord ? every(translations) : new Set([...every(translations), ...every((word) => sharedTranslations(word, index.spanish))]);
  let guessed = false;
  for (const [word, roots] of index.words) {
    if (hits.has(word)) continue;
    const quality = meets(roots, spanish) ? 0.75 : meets(roots, alike) ? 0.65 : meets(roots, kinds) ? 0.6 : sameFamily(base, roots[0]) ? 0.7 : found ? 0 : typoScore(typed, word);
    if (quality > 0) { hits.set(word, { quality, exact: false }); guessed = true; }
  }
  if (!found && !guessed && !isListed(base)) { // a typo in a word this store does not use, but whose meaning we know: "presant" is "present", which is "gift"
    for (const word of similarWords.known) {
      if (typoScore(typed, word) < 0.6) continue;
      for (const [own, roots] of index.words) if (roots.includes(word) || meets(roots, translations(word)) || meets(roots, similarWords(word)) || meets(roots, kindsOf(word))) hits.set(own, { quality: 0.45, exact: false });
    }
  }
  return hits;
}

// ---------- the search
export function searchStore(products: StoreProduct[], query: string, keep: (product: StoreProduct) => boolean = () => true): StoreMatches {
  let request = readRequest(query);
  // "No show socks" in a store that sells them is a name, not a wish: then the sentence is read again with that word kept.
  const names = request.without.length ? indexOf(products).items.map((item) => item.name) : [];
  const named = request.without.filter((word) => names.some((name) => name.includes(` no ${word} `) || name.includes(` not ${word} `) || name.includes(` without ${word} `) || name.includes(` sin ${word} `)));
  if (named.length) request = { ...request, without: request.without.filter((word) => !named.includes(word)), words: [...request.words, ...named] };

  const first = lookFor(products, query, request, keep);
  if (!first.relaxed && first.exact.length + first.close.length > 0) return first;
  const words = request.words.filter((word) => !looseWords.has(stem(word)));
  if (words.length === request.words.length) return first;
  const second = lookFor(products, query, { ...request, words, browse: words.length === 0 }, keep); // "gift under 30": anything under 30, called close
  const close = [...second.exact, ...second.close].slice(0, maxClose);
  return second.relaxed || close.length === 0 ? first : { exact: [], close, request, relaxed: false };
}

// A product is left out when its name says the unwanted word, or when every choice it comes in does. A black and a gray hoodie on one page stays.
function isUnwanted(product: StoreProduct, without: string[]): boolean {
  if (!without.length) return false;
  const roots = new Set(without.flatMap(rootsOf).flatMap((root) => [root, ...translations(root)])); // "sin negro" also leaves out black
  const says = (text: string) => wordsOf(text).some((word) => rootsOf(word).some((root) => roots.has(root)));
  const variants = product.variants || [];
  return says(product.name) || says(product.category?.name || "") || (variants.length > 0 && variants.every((variant) => says(variant.title)));
}

function lookFor(products: StoreProduct[], query: string, request: StoreRequest, wanted: (product: StoreProduct) => boolean): StoreMatches {
  const keep = (product: StoreProduct) => wanted(product) && !isUnwanted(product, request.without);
  const price = (product: StoreProduct) => priceSummary(product).from;
  const fits = (product: StoreProduct) => (request.min === null || price(product) >= request.min) && (request.max === null || price(product) <= request.max)
    && (!request.onSale || saleInfo(product).onSale) && (!request.inStock || productInStock(product));
  const limited = request.min !== null || request.max !== null || request.onSale || request.inStock;
  const { words } = request;

  type Found = { product: StoreProduct; score: number; exact: boolean; share: number };
  let found: Found[];
  const asked = limited || request.cheapFirst || request.browse || request.without.length > 0 || !query.trim();
  if (words.length === 0) found = !asked ? [] : products.filter(keep).map((product) => ({ product, score: 0, exact: true, share: 1 }));
  else {
    const index = indexOf(products);
    const hits = words.map((word) => hitsFor(word, index));
    words.forEach((word, i) => { // "tea pot" typed for "teapot"
      if (i === 0 || (words[i - 1] + word).length < 5) return;
      for (const [own, hit] of hitsFor(words[i - 1] + word, index)) if (hit.exact && hit.quality >= 0.9) for (const at of [i - 1, i]) if (!hits[at].get(own)?.exact) hits[at].set(own, hit);
    });
    // Best hit of each word in each product. A word few products share says more than one they all have.
    const table = index.items.map((item) => hits.map((list) => {
      let best = 0;
      let exact = false;
      const [small, other] = list.size < item.words.size ? [list, item.words] : [item.words, list];
      for (const word of small.keys()) {
        if (!other.has(word)) continue;
        const hit = list.get(word)!;
        best = Math.max(best, hit.quality * item.words.get(word)!);
        exact ||= hit.exact;
      }
      return { best, exact };
    }));
    const rare = words.map((_, i) => Math.log(1 + products.length / Math.max(1, table.filter((row) => row[i].best > 0).length)));
    const phrase = ` ${words.join(" ")} `;
    found = index.items.map((item, row) => ({
      product: item.product,
      score: table[row].reduce((sum, cell, i) => sum + cell.best * rare[i], 0) + (item.name.includes(phrase) ? 5 : 0),
      exact: table[row].every((cell) => cell.exact),
      share: table[row].filter((cell) => cell.best > 0).length / words.length,
    })).filter((item) => item.score > 0 && keep(item.product));
  }

  const byScore = (a: Found, b: Found) => b.score - a.score;
  const pick = (list: Found[]) => {
    const exact = list.filter((item) => item.exact).sort(byScore);
    const guesses = list.filter((item) => !item.exact).sort(byScore);
    const close = guesses.filter((item) => item.score >= guesses[0].score * 0.35 && (exact.length === 0 || item.share >= 0.5)).slice(0, maxClose);
    return { exact: exact.map((item) => item.product), close: close.map((item) => item.product) };
  };
  const matches = pick(found.filter((item) => fits(item.product)));
  if (matches.exact.length + matches.close.length > 0 || !limited) return { ...order(matches), request, relaxed: false };

  // Right kind of product, but not at that price (or not on sale): show the nearest instead of an empty page.
  const away = (product: StoreProduct) => Math.max((request.min ?? 0) - price(product), price(product) - (request.max ?? Infinity), 0);
  const nearest = pick(found);
  return { exact: [], close: [...nearest.exact, ...nearest.close].sort((a, b) => away(a) - away(b)).slice(0, maxClose), request, relaxed: true };

  function order(lists: { exact: StoreProduct[]; close: StoreProduct[] }) {
    if (request.cheapFirst) for (const list of [lists.exact, lists.close]) list.sort((a, b) => price(a) - price(b));
    return lists;
  }
}
