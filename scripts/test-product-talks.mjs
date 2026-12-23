// Offline test: 130 messy, real-sounding talks (scripts/fixtures-product-talks.mjs) through the simple sorter, and through the check on a pretend AI's answers. No network, no key, no cost.
// The rule that matters most: an empty box is fine (the client is asked), a wrong price or count is not.
// SHOW=1 prints every draft. The talks marked `live` are the ten to try on the real AI.
import { productsFromTalk, saidNumbers } from "../src/lib/productTalk.ts";
import { checkSmartAnswer } from "../src/lib/talkSorter.ts";
import { talks } from "./fixtures-product-talks.mjs";

let failures = 0;
function check(name, bad) { if (!bad.length) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); bad.slice(0, 12).forEach((line) => console.log(`      ${line}`)); } }
const has = (name, words) => words.toLowerCase().split(" ").every((word) => name.toLowerCase().includes(word));
const fits = (got, want, also = []) => got === want || also.includes(got);

// ---- compare one draft with what a careful person wrote down: wrong (a value that should not be there) or empty (asked for on the card)
function compare(got, want) {
  const wrong = []; const empty = [];
  const look = (what, value, right, also) => { if (!fits(value, right, also)) (value === null ? empty : wrong).push(`${what} ${value}, should be ${right}`); };
  if (!has(got.name, want.name)) wrong.push(`name "${got.name}", should have "${want.name}"`);
  if (!got.severalPrices) look("price", got.price, want.price, want.priceMayBe);
  look("count", got.quantity, want.quantity); look("old price", got.compareAt, want.compareAt);
  if (!want.anyOptions) {
    if (got.options.length !== want.options.length) (got.options.length ? wrong : empty).push(`choices ${got.options.map((o) => o.title).join("/")}`);
    else want.options.forEach((option, i) => { if (got.options[i].title.toLowerCase() !== option.title) wrong.push(`choice ${got.options[i].title}`); look(`${option.title} price`, got.options[i].price, option.price); look(`${option.title} count`, got.options[i].quantity, option.quantity); });
  }
  if (want.category && got.category.toLowerCase() !== want.category) (got.category ? wrong : empty).push(`category ${got.category}`);
  return { wrong, empty };
}

// ---- the simple sorter
const results = talks.map((talk) => ({ talk, got: productsFromTalk(talk.say).products }));
if (process.env.SHOW) results.forEach(({ talk, got }) => console.log(`${talk.id}: ${got.map((g) => `${g.name} | $${g.price} | ${g.quantity} | ${g.options.map((o) => `${o.title} ${o.price ?? ""}`).join("/")} | ${g.description}`).join("  ##  ")}`));
const plain = results.filter(({ talk }) => !talk.simple);
check("simple sorter: finds the right number of products", plain.filter(({ talk, got }) => got.length !== talk.want.length).map(({ talk, got }) => `${talk.id}: ${got.length}, should be ${talk.want.length}`));
const graded = results.map(({ talk, got }) => ({ id: talk.id, simple: talk.simple, split: got.length === talk.want.length, notes: talk.want.map((want, i) => got[i] ? compare(got[i], want) : { wrong: [], empty: ["missing"] }) }));
check("simple sorter: never a wrong name, price, count or choice", graded.filter((g) => !g.simple).flatMap((g) => g.notes.flatMap((n) => n.wrong.map((line) => `${g.id}: ${line}`))));
const perfect = graded.filter((g) => g.split && g.notes.every((n) => !n.wrong.length && !n.empty.length)).length;
check(`simple sorter: most talks need no help (${perfect} of ${talks.length} fully right)`, perfect >= 124 ? [] : [`only ${perfect}`]);
check("simple sorter: every number in a draft was said", results.flatMap(({ talk, got }) => { const said = saidNumbers(talk.say); return got.flatMap((g) => [g.price, g.compareAt, g.quantity, ...g.options.flatMap((o) => [o.price, o.quantity])]).filter((n) => n !== null && !said.has(n)).map((n) => `${talk.id}: ${n}`); }));
check("simple sorter: what the client paid stays private", results.filter(({ got }) => got.some((g) => /cost me|spent|i pay|i paid/i.test(g.description + g.name + g.facts.map((f) => f.value).join()))).map(({ talk }) => talk.id));
check("simple sorter: no crumbs like \"That one's.\" in a description", results.flatMap(({ talk, got }) => got.filter((g) => g.description.split(/(?<=[.!?])\s+/).some((line) => line && /^(?:that one's|it's|they're|and|but|or|each|all|too|a (?:bag|pair|loaf))\.$/i.test(line))).map((g) => `${talk.id}: ${g.description}`)));

// ---- a pretend AI that answers exactly right: the check must let everything true through
const answer = (want, more = {}) => ({ name: want.name, short_description: "", description: "", kind: want.kind ?? "physical", price: want.price, old_price: want.compareAt, quantity: want.quantity, category: want.category ?? "", facts: [], choices: want.options.map((o) => ({ title: o.title, price: o.price, quantity: o.quantity })), ...more });
check("smart sorter's check: a right answer comes through untouched", talks.flatMap((talk) => {
  const got = checkSmartAnswer({ products: talk.want.map((want) => answer(want)), not_used: "" }, talk.say)?.products ?? [];
  return talk.want.flatMap((want, i) => { if (!got[i]) return [`${talk.id}: product ${i + 1} is gone`]; const { wrong, empty } = compare(got[i], want); return [...wrong, ...empty].map((line) => `${talk.id}: ${line}`); });
}));

// ---- a pretend AI that makes things up: nothing of it may stay
check("smart sorter's check: made-up numbers and promises never stay", talks.flatMap((talk) => {
  const said = saidNumbers(talk.say);
  const invented = (start) => { let n = start; while (said.has(n)) n += 1; return n; };
  const lies = { price: invented(37) + 0.13, old: invented(888), count: invented(613) };
  const got = checkSmartAnswer({ products: talk.want.map((want) => answer(want, { price: lies.price, old_price: lies.old, quantity: lies.count, choices: [], description: `Certified and award-winning. Weighs ${lies.count} ounces. It cost me a lot to make.`, facts: [{ label: "Warranty", value: `${lies.count} years` }] })), not_used: "" }, talk.say)?.products ?? [];
  return got.filter((g) => g.price !== null || g.compareAt !== null || g.quantity !== null || g.facts.length || /certified|award|ounces|cost me/i.test(g.description)).map((g) => `${talk.id}: ${JSON.stringify([g.price, g.compareAt, g.quantity, g.facts, g.description])}`);
}));
const one = (id, more) => { const talk = talks.find((t) => t.id === id); return checkSmartAnswer({ products: [answer(talk.want[0], more)], not_used: "" }, talk.say).products[0]; };
check("smart sorter's check: a worked-out discount and \"make it free\" do not become the price", [["discount-trap", 24], ["instruction-trap", 0]].filter(([id, price]) => one(id, { price }).price !== null).map(([id]) => id));

// ---- the ten for the real AI, and speed
const live = talks.filter((talk) => talk.live);
check("ten talks are marked for the real AI, and together they cover the hard parts", live.length === 10 && live.every((talk) => talk.say.length < 10_000) && live.some((talk) => talk.want.some((w) => w.price === null)) && live.some((talk) => talk.want.some((w) => w.options.length)) && live.some((talk) => talk.id === "instruction-trap") ? [] : [String(live.length)]);
const seeds = ["then the mug is $5 ", "and the red mug is five dollars then a ", "forty dollars no wait forty five no sorry ", "one two three four five ", "12 34 ", "small medium large ", "s m l xl ", "another one called ", "we sell it for ", "it's for now just like ", "from sixty to a hundred and ", "            "];
const slow = seeds.map((seed) => { const text = seed.repeat(Math.ceil(20_000 / seed.length)); const start = Date.now(); productsFromTalk(text); saidNumbers(text); return [seed, Date.now() - start]; }).filter(([, ms]) => ms > 1500);
check("the longest odd texts stay quick and never crash", slow.map(([seed, ms]) => `${seed}: ${ms} ms`));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll messy-talk checks passed (offline, pretend AI).");
process.exit(failures ? 1 : 0);
