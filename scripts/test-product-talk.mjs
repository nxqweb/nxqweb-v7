// Offline test: "talk to add products" (src/lib/productTalk.ts, dictation.ts, talkToAdd.ts). Plain rules, a pretend browser microphone and a pretend database: no network, no key.
import fs from "node:fs";
import { joinProducts, maxTalkProducts, missingFrom, payloadFromTalk, productsFromTalk, readNumber } from "../src/lib/productTalk.ts";
import { addSpoken, dictationSupport, startDictation } from "../src/lib/dictation.ts";
import { createTalkGateway, friendlySaveError, saveTalkedProduct, talkToAddOn } from "../src/lib/talkToAdd.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const talk = (text) => productsFromTalk(text).products;
const one = (text) => talk(text)[0];
const brief = (list) => JSON.stringify(list.map((p) => [p.name, p.price, p.quantity]));

// ---- numbers
check("spoken numbers are read", readNumber("twenty five") === 25 && readNumber("one hundred and five") === 105 && readNumber("two thousand three hundred") === 2300 && readNumber("a dozen") === 12 && readNumber("two dozen") === 24 && readNumber("1,200") === 1200);
check("money said as two numbers has cents, a count said that way is not guessed", readNumber("nineteen ninety nine", true) === 19.99 && readNumber("five fifty", true) === 5.5 && readNumber("nineteen ninety nine") === null);

// ---- several products in one breath, without any punctuation (this is what dictation gives)
const breath = "okay so product one is a vanilla candle it's twenty dollars and I have fifteen of them it burns for about 40 hours and it's made of soy wax product two is a lavender soap bar it costs six ninety nine we have 30 in stock product three is a wooden wick candle that smells like campfire small is 12 dollars medium is 18 dollars and large is 25 dollars I have 5 of each";
const three = talk(breath);
check("three products come out of one breath", brief(three) === JSON.stringify([["Vanilla candle", 20, 15], ["Lavender soap bar", 6.99, 30], ["Wooden wick candle", 12, null]]), brief(three));
check("sizes with their own price become choices, and 'of each' counts for all of them", JSON.stringify(three[2].options) === JSON.stringify([{ title: "Small", price: 12, quantity: 5 }, { title: "Medium", price: 18, quantity: 5 }, { title: "Large", price: 25, quantity: 5 }]));
check("the description keeps their words and drops the price talk", three[0].description === "It burns for about 40 hours. Made of soy wax." && three[2].description === "Wooden wick candle that smells like campfire.", `${three[0].description} | ${three[2].description}`);
check("facts are picked up as said", JSON.stringify(three[0].facts) === JSON.stringify([{ label: "Burn time", value: "40 hours" }, { label: "Material", value: "soy wax" }]));
check("'product to' heard for 'product two', a dozen, and 'next product' all split", brief(talk("Product one, wool socks, nineteen dollars and fifty cents, product to, beanie, a dozen in stock, $22. next product is a one of a kind quilt for $1,200")) === JSON.stringify([["Wool socks", 19.5, null], ["Beanie", 22, 12], ["One of a kind quilt", 1200, null]]));
check("first, second and last product split", brief(talk("first product is a plate it's $4 second product is a bowl it's $6 and the last product is a cup it's $3")) === JSON.stringify([["Plate", 4, null], ["Bowl", 6, null], ["Cup", 3, null]]));
check("a set of three candles stays one product, and a repeated 'product one' does not split", talk("product one is a set of three candles for thirty dollars").length === 1 && talk("product one is a mug for $5 like I said product one is the mug").length === 1);

// ---- typed lists
check("numbered lists and one product per line split", brief(talk("1. Red scarf $20\n2. Blue hat $15, 4 left\n3. Gloves")) === JSON.stringify([["Red scarf", 20, null], ["Blue hat", 15, 4], ["Gloves", null, null]]) && brief(talk("Red scarf $20\nBlue hat $15")) === JSON.stringify([["Red scarf", 20, null], ["Blue hat", 15, null]]));
check("one description over several lines is not cut into pieces", talk("Handmade wallet for $45\nSix card slots\nReal leather").length === 1);
check("sizes on their own lines are not products", talk("Candle\nSmall $5\nLarge $8").length === 1 && one("Candle\nSmall $5\nLarge $8").options.length === 2 && talk("Mug $5\nPlate $6\nBowl").length === 3);
const mug = talk("Product 1: The Boss Mug. $14.99, was $19.99. Comes in black, white and red. Put it in the drinkware category. Product 2: Salt and pepper grinder, price is 35, quantity 12.");
check("sale price, choices, category and a name with 'and' in it", mug[0].name === "The Boss Mug" && mug[0].price === 14.99 && mug[0].compareAt === 19.99 && mug[0].category === "Drinkware" && mug[0].options.map((o) => o.title).join() === "Black,White,Red" && mug[1].name === "Salt and pepper grinder" && mug[1].price === 35 && mug[1].quantity === 12, JSON.stringify(mug));

// ---- never make things up
check("a size, a burn time and a head count are not prices", ["a tarp 10 by 12 feet", "candle that burns 40 hours", "a tent for 4 people", "honey jar 16 oz"].every((text) => one(text).price === null));
check("a shipping price is not the product's price", one("blanket shipping is 5 dollars and it's fifty dollars").price === 50 && one("a blanket with 5 dollars shipping").price === null);
check("what was not said stays empty and is asked for", one("it's 20 dollars").name === "" && missingFrom(one("it's 20 dollars")).join() === "a name" && missingFrom(one("a red scarf")).join() === "a price" && one("a red scarf for $5").quantity === null);
check("two different prices are flagged, not silently picked", one("a lamp for $20 or maybe it costs $25").severalPrices === true && one("a lamp for $20").severalPrices === false);
check("every price in a draft was really said", [breath, "Red scarf $20\nBlue hat $15"].every((text) => talk(text).every((p) => [p.price, p.compareAt, ...p.options.map((o) => o.price)].filter((v) => v !== null).every((v) => [20, 6.99, 12, 18, 25, 15].includes(v)))));
const intro = productsFromTalk("I'm adding stuff for my new winter collection today. Product one, wool socks, $19");
check("words before the first product are handed back, not lost", /winter collection/.test(intro.leftover) && intro.products.length === 1);
const lots = productsFromTalk(Array.from({ length: 30 }, (_, i) => `${i + 1}. Mug number ${i + 1} costs $5`).join("\n"));
check(`more than ${maxTalkProducts} products: the rest is handed back`, lots.products.length === maxTalkProducts && lots.tooMany && /Mug number 30/.test(lots.leftover));
check("markup is taken out, odd input does not break it", one("a <b>lamp</b> <script>x</script> $5").name === "Lamp x" && !/[<>]/.test(JSON.stringify(talk("<img src=x onerror=1> lamp > $5"))) && ["", "   ", "...", null, undefined].every((v) => productsFromTalk(v).products.length === 0));
const started = Date.now(); productsFromTalk("product one is a candle and it's twenty twenty twenty and ".repeat(400)); productsFromTalk("a ".repeat(10000)); productsFromTalk("twenty ".repeat(3000)); productsFromTalk("1 by ".repeat(4000));
check("very long talk stays quick", Date.now() - started < 3000, `${Date.now() - started} ms`);

// ---- saving
const payload = payloadFromTalk(three[2]);
check("the save has the form's own fields, a new draft only (never an id)", !("id" in payload) && payload.base_price === 12 && payload.variants.length === 3 && payload.variants[2].price === 25 && payload.variants[2].inventory_quantity === 5 && payload.variants.every((v) => v.inventory_policy === "deny" && v.reserved_quantity === 0));
const plain = payloadFromTalk(three[0]);
check("one plain product gets one default choice with its count", plain.variants.length === 1 && plain.variants[0].title === "Default" && plain.variants[0].inventory_quantity === 15 && plain.attributes[0].label === "Burn time");
check("an old price only counts when it is higher, and a download has no shipping or stock", payloadFromTalk({ ...three[0], compareAt: 10 }).compare_at_price === "" && payloadFromTalk({ ...three[0], compareAt: 30 }).compare_at_price === "30" && one("a planner, it's a digital download for 5 dollars").productType === "digital" && payloadFromTalk(one("a planner, it's a digital download for 5 dollars")).requires_shipping === false);
const joined = joinProducts(one("a red scarf for $20"), one("made of wool I have 4 of them"));
check("joining two drafts keeps the first and fills the gaps", joined.name === "Red scarf" && joined.price === 20 && joined.quantity === 4 && /wool/i.test(joined.description));

const calls = [];
const pretend = (answers) => createTalkGateway({ rpc: async (name, args) => { calls.push([name, args]); return answers[name] ?? { data: null, error: null }; } });
const good = { save_my_commerce_product: { data: { id: "p1", status: "draft" }, error: null }, save_my_commerce_category: { data: { id: "c9" }, error: null }, assign_my_commerce_product_category: { data: {}, error: null } };
let result = await saveTalkedProduct(pretend(good), mug[0], [{ id: "c1", name: "drinkware" }]);
check("a known category is reused whatever the capitals", result.id === "p1" && result.note === "" && calls.map((c) => c[0]).join() === "save_my_commerce_product,assign_my_commerce_product_category" && calls[1][1].category_uuid === "c1");
result = await saveTalkedProduct(pretend(good), mug[0], []);
check("a new category is made once and remembered for the next product", result.categories.length === 1 && result.categories[0].id === "c9");
result = await saveTalkedProduct(pretend({ ...good, assign_my_commerce_product_category: { data: null, error: { message: "x" } } }), mug[0], []);
check("a category problem never loses the saved product", result.id === "p1" && /not put in the category/.test(result.note));
result = await saveTalkedProduct(pretend({ save_my_commerce_product: { data: null, error: { message: "Monthly Commerce product limit reached (25). Existing items can still be edited." } } }), mug[0], []);
check("the plan's monthly limit is said in plain words, other server text is never shown", /25 new products a month/.test(result.error) && !/duplicate key/.test(friendlySaveError("duplicate key value violates")));

// ---- the microphone, with a pretend browser
class Pretend { constructor() { Pretend.made.push(this); } start() { this.started = true; } stop() { this.onend?.(); } abort() {} say(list) { this.onresult({ resultIndex: 0, results: list.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal })) }); } }
const listen = (options = {}) => { Pretend.made = []; const log = { text: [], stops: [] }; const d = startDictation(Pretend, { onText: (t) => log.text.push(t), onHearing: (t) => { log.hearing = t; }, onStop: (p) => log.stops.push(p) }, options); return { d, log }; };
let { d, log } = listen();
Pretend.made[0].say([["product one", false]]); Pretend.made[0].say([["product one", true]]); Pretend.made[0].say([["product one", true], [" is a", false]]); Pretend.made[0].say([["product one", true], [" is a mug", true]]);
check("finished words arrive once each, unfinished words are only shown", log.text.join("|") === "product one|is a mug" && log.hearing === "");
Pretend.made[0].onend();
check("a pause does not end the talk: it starts listening again", Pretend.made.length === 2 && log.stops.length === 0);
Pretend.made[1].say([["five dollars", false]]); d.stop();
check("stopping keeps the words that were still being worked out, and says it stopped once", log.text.at(-1) === "five dollars" && log.stops.length === 1 && log.stops[0] === null);
({ log } = listen()); Pretend.made[0].onerror({ error: "not-allowed" }); Pretend.made[0].onend();
check("a blocked microphone is reported and not tried again", log.stops.join() === "blocked" && Pretend.made.length === 1);
({ log } = listen()); for (let i = 0; i < 20 && !log.stops.length; i += 1) Pretend.made.at(-1).onend();
check("silence switches it off by itself", log.stops.join() === "stopped" && Pretend.made.length <= 7);
listen({ android: true }); const phone = Pretend.made[0].continuous; listen({}); check("Android listens sentence by sentence (it repeats itself otherwise)", phone === false && Pretend.made[0].continuous === true);
check("support: none without the browser part, blocked when the page may not use the microphone", dictationSupport({}).state === "none" && dictationSupport({ webkitSpeechRecognition: Pretend, document: { featurePolicy: { allowsFeature: () => false } } }).state === "blocked" && dictationSupport({ webkitSpeechRecognition: Pretend, isSecureContext: true, document: {} }).state === "ready");
check("spoken words join the box with one space", addSpoken("a mug", " for five ") === "a mug for five" && addSpoken("a mug\n", "next") === "a mug\nnext" && addSpoken("", "x") === "x");

// ---- prices that need a second look
const first = (text) => productsFromTalk(text).products[0];
check("\"three for ten dollars\" is flagged, because it is not the price of one", first("Lemon soap, three for ten dollars").offerPrice === true && first("Lemon soap is 5 dollars each or three for ten dollars").price === 5 && !first("Lemon soap is 5 dollars each or three for ten dollars").offerPrice);
check("a sale price is the price, and the higher one becomes the old price", ["Wool scarf costs 60 but on sale for 40", "Wool scarf. It's 60 dollars but it's on sale for 40 dollars", "Wool scarf was 60 dollars, sale price is 40"].every((text) => { const p = first(text); return p.price === 40 && p.compareAt === 60 && !p.severalPrices; }));

// ---- wiring and promises
const page = read("src/pages/ClientCommerceProducts.tsx"); const box = read("src/components/ProductTalkBox.tsx"); const libs = read("src/lib/productTalk.ts") + read("src/lib/dictation.ts") + read("src/lib/talkToAdd.ts");
check("switched off until the owner says so, and the page only shows it behind the switch", talkToAddOn === false && /talkToAddOn && supabase \?/.test(page) && /talkGateway \? <ProductTalkBox/.test(page));
check("making the drafts again asks first when the client typed changes, and an offer price is asked about", /open\.some\(\(card\) => card\.edited\) && !window\.confirm/.test(box) && /product\.offerPrice && product\.price !== null/.test(box));
check("no outside service and no recording anywhere", !/fetch\(|https?:\/\/|MediaRecorder|getUserMedia/.test(libs + box));
check("nothing here can publish: it only calls the four known functions", [...libs.matchAll(/rpc\("([a-z_]+)"/g)].map((m) => m[1]).sort().join() === "assign_my_commerce_product_category,get_my_commerce_categories,save_my_commerce_category,save_my_commerce_product");
check("the screen says where the sound goes and that drafts are private", /We never receive or keep the sound/.test(box) && /such as Google or Apple/.test(box) && /private drafts/.test(box));
const toml = read("netlify.toml");
check("our own pages may ask for the microphone, everything else stays shut", /Permissions-Policy = "camera=\(\), microphone=\(self\), geolocation=\(\), payment=\(\)/.test(toml));
check("client websites still block the microphone", ["business-v1", "business-v2"].every((t) => /microphone=\(\)/.test(read(`templates/${t}/_headers`))));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll product-talk checks passed (offline).");
process.exit(failures ? 1 : 0);
