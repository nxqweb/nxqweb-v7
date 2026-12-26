// The browser's side of the smart (AI) sorter for "talk to add products". The AI is not trusted: every price, old price and count it returns must be a number the client
// really said, or the box stays empty and the card asks for it. Sentences and facts with a number or a promise the client never said are dropped.
// Whatever goes wrong, the simple sorter's drafts are used and the client is told in one line.
import { maxTalkProducts, ownCost, productsFromTalk, saidNumbers, type TalkedFact, type TalkedOption, type TalkedProduct, type TalkResult } from "./productTalk.ts";

export const smartSortMaxLength = 10_000; // same as MAX_WORDS_LENGTH in the function; longer talks go straight to the simple sorter
export type SmartSorter = (words: string) => Promise<{ result: TalkResult | null; note: string }>;

const plain = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[<>]/g, " ").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim().slice(0, max).trim() : "");
const rows = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row)) : []);
const tokens = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

// Words that promise something to a shopper. They may only stand in a draft when the client used them.
const promises = /\b(?:organic|vegan|natural|non-?toxic|hypoallergenic|allergen|gluten|cruelty|certified|approved|fda|safe|guaranteed?|warranty|lifetime|waterproof|handmade|hand-?crafted|hand-?poured|eco-?friendly|sustainable|recycled|genuine|authentic|solid gold|sterling|bpa|cures?|heals?|treats?|free shipping|best|finest|premium|luxur\w+|award\S*)\b/gi;

export function checkSmartAnswer(answer: unknown, words: string): TalkResult | null {
  const said = saidNumbers(words);
  const spoken = words.toLowerCase();
  const spokenTokens = new Set(tokens(words));
  const number = (value: unknown, whole: boolean) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1_000_000 && (!whole || Number.isInteger(value)) && said.has(Math.round(value * 100) / 100) ? value : null);
  const honest = (text: string) => !new RegExp(`\\b${ownCost}\\b`, "i").test(text) && (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).every((part) => said.has(Math.round(Number(part.replace(/,/g, "")) * 100) / 100)) && (text.match(promises) ?? []).every((promise) => spoken.includes(promise.toLowerCase()));
  const sentences = (text: string) => (text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|\.(?=\d)[^.!?]*[.!?]?|$)/g) ?? []).map((part) => part.trim()).filter((part) => part && honest(part)).join(" ");

  const root = answer && typeof answer === "object" ? (answer as Record<string, unknown>) : {};
  const products = rows(root.products).slice(0, maxTalkProducts).map((row): TalkedProduct => {
    const name = plain(row.name, 120);
    const known = tokens(name).some((token) => token.length > 1 && spokenTokens.has(token)) && honest(name);
    const options = rows(row.choices).slice(0, 20).map((choice): TalkedOption => ({ title: plain(choice.title, 60), price: number(choice.price, false), quantity: number(choice.quantity, true) })).filter((choice) => choice.title && honest(choice.title));
    const price = number(row.price, false) ?? options.find((option) => option.price !== null)?.price ?? null;
    const old = number(row.old_price, false);
    const category = plain(row.category, 60);
    return {
      name: known ? name : "",
      shortDescription: sentences(plain(row.short_description, 160)),
      description: sentences(plain(row.description, 4000)),
      productType: row.kind === "digital" || row.kind === "service" ? row.kind : "physical",
      price,
      compareAt: old !== null && (price === null || old > price) ? old : null,
      quantity: options.length ? null : number(row.quantity, true),
      category: tokens(category).some((token) => spokenTokens.has(token)) ? category : "",
      facts: rows(row.facts).slice(0, 12).map((fact): TalkedFact => ({ label: plain(fact.label, 60), value: plain(fact.value, 300) })).filter((fact) => fact.label && fact.value && honest(`${fact.label} ${fact.value}`)),
      options: options.length > 1 ? options : [],
      severalPrices: false,
    };
  }).filter((product) => product.name || product.price !== null || product.description);
  if (!products.length) return null;
  return { products, leftover: plain(root.not_used, 4000), tooMany: rows(root.products).length > maxTalkProducts };
}

const simpleNote = "The smart sorter could not be reached, so the simple one made these drafts. Check them a little closer.";
type Functions = { invoke: (name: string, options: { body: Record<string, unknown> }) => Promise<{ data: unknown; error: unknown }> };

export function createSmartSorter(functions: Functions): SmartSorter {
  let last: { words: string; result: TalkResult } | null = null; // pressing the button again on the same words does not use up another sort
  return async (words) => {
    if (last?.words === words) return { result: last.result, note: "" };
    if (words.length > smartSortMaxLength) return { result: null, note: "That was a long one, so the simple sorter made these drafts. Check them a little closer." };
    let data: Record<string, unknown> = {};
    try {
      const reply = await functions.invoke("sort-spoken-products", { body: { words } });
      if (!reply.error && reply.data && typeof reply.data === "object") data = reply.data as Record<string, unknown>;
    } catch { /* answered below */ }
    if (data.reason === "cap") return { result: null, note: "You have used all your smart sorts for this month, so the simple sorter made these drafts. It works best when you say \"product one\", \"product two\" and the price of each." };
    const result = data.ok === true ? checkSmartAnswer(data.answer, words) : null;
    if (!result) return { result: null, note: simpleNote };
    last = { words, result };
    const left = typeof data.left === "number" ? data.left : null;
    const simple = productsFromTalk(words).products.length;
    const fewer = result.products.length < simple && result.products.length === 1 ? " We found one product. If there were more, say \"product one\", \"product two\"." : "";
    return { result, note: `${left !== null && left <= 10 ? `You have ${left} smart ${left === 1 ? "sort" : "sorts"} left this month.` : ""}${fewer}`.trim() };
  };
}
