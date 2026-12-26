// Offline test: "say or type what you're looking for" on a store. Exact matches, close matches (typos, similar words), a price said in the sentence,
// and the promise that a search never leaves the page (no server call, no cost).
import fs from "node:fs";
import { findProducts, noFilters, requestLabel } from "../src/lib/storeFilters.ts";
import { maxClose, maxQuery, readRequest, stem, typoDistance } from "../src/lib/storeSearch.ts";
import { isListed, similarWords } from "../src/lib/storeSearchWords.ts";
import { spanishSingular, spanishWords } from "../src/lib/storeSearchSpanish.ts";
import { speechProblem } from "../src/lib/useSpeechToText.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const item = (id, name, category, price, text = "", extra = {}) => ({ id, name, slug: id, base_price: price, compare_at_price: extra.was, short_description: text, category: { slug: category.toLowerCase().replace(" ", "-"), name: category }, variants: [{ id: `${id}-v`, title: extra.variant || "Default", price, available_quantity: extra.stock ?? 9, inventory_policy: "deny" }] });
const shop = [
  item("vanilla", "Vanilla candle", "Candles", 18, "Soy wax, 40 hour burn.", { was: 24 }), item("cedar", "Cedar candle", "Candles", 20, "Warm and woody."), item("lavender", "Lavender candle", "Candles", 34, "Helps you relax before bed."),
  item("oat", "Oat soap", "Soap", 7, "Gentle bar for dry skin."), item("coal", "Charcoal soap", "Soap", 9, "Deep clean.", { was: 12, stock: 0 }),
  item("clay", "Clay mug", "Mugs", 28, "Made by hand, 12 oz."), item("teapot", "Teapot", "Mugs", 45, "Holds plenty."),
  item("night", "Cozy night set", "Gift sets", 65, "Candle, mug and soap."), item("bath", "Bath day set", "Gift sets", 48, "Three soaps and a candle."),
  item("shirt", "Cotton T-shirt", "Clothes", 25, "Soft cotton.", { variant: "Red / Large" }), item("ring", "Silver ring", "Jewelry", 55, "Plain band."),
];
const order = JSON.stringify(shop);
const find = (query, change = {}) => { const found = findProducts(shop, { ...noFilters, query, ...change }); return { ...found, exact: found.exact.map((p) => p.id).join(","), close: found.close.map((p) => p.id).join(",") }; };
const has = (list, ...ids) => ids.every((id) => list.split(",").includes(id));

// ---- real matches
check("real matches come first, the product name counting most", find("candle").exact.startsWith("vanilla,cedar,lavender") && has(find("candle").exact, "night", "bath") && find("clay mug").exact === "clay" && find("red shirt").exact === "shirt");
check("one or many, joined or split: soaps, tea pot, t shirt, tshirt", has(find("soaps").exact, "oat", "coal") && find("tea pot").exact === "teapot" && find("t shirt").exact === "shirt" && find("tshirt").exact === "shirt");
check("small talk around the words does not matter", find("hi, I'm looking for a clay mug please").exact === "clay" && find("can you show me some soap").exact === find("soap").exact);

// ---- close matches
const typos = { "vanila candel": "vanilla", kandle: "cedar", lavander: "lavender", "charcol sope": "coal", vannil: "vanilla", acndle: "vanilla", jewelery: "ring" };
check("typos and spelling by ear are found, and marked as close, not as a match", Object.entries(typos).every(([typed, id]) => find(typed).exact === "" && has(find(typed).close, id)), JSON.stringify(Object.keys(typos).map((t) => find(t).close)));
check("similar words: cup finds mugs, present and presant find gifts, tee finds the T-shirt, jewelry finds the ring", has(find("cup").close, "clay") && has(find("present").close, "night", "bath") && has(find("presant").close, "night") && has(find("tee").close, "shirt") && has(find("jewelry").exact, "ring"));
check("a few words that fit are enough for a close match, the best one first", find("something calming for bedtime").exact === "" && has(find("something calming for bedtime").close, "lavender") && find("vanilla candle with a wooden lid").close.startsWith("vanilla"));
check("short look-alikes are not mixed up, and nonsense finds nothing", find("soup").close === "" && find("rug").close === "" && find("zzzzz").exact + find("zzzzz").close === "" && find("chainsaw").close === "");
check("no product is in both lists, and the close list has an end", ["candle", "soap set", "red candle", "gift"].every((q) => { const f = find(q); return !f.close || !f.close.split(",").some((id) => f.exact.split(",").includes(id)); }) && findProducts(Array.from({ length: 60 }, (_, i) => item(`m${i}`, `Mug ${i}`, "Mugs", 5)), { ...noFilters, query: "cup" }).close.length === maxClose);

// ---- prices and other wishes in the sentence
const money = (value) => `$${value}`;
const asks = (query, min, max) => { const r = readRequest(query); return r.min === min && r.max === max; };
check("a price said in the sentence is understood", asks("a gift under $30", null, 30) && asks("less than 20 dollars", null, 20) && asks("mug over 15 bucks", 15, null) && asks("gifts between 40 and 60 dollars", 40, 60) && asks("from $10 to $20", 10, 20) && asks("sofa under $1,200", null, 1200) && asks("candle for 20 dollars", 15, 25) && asks("mug under 12.50", null, 12.5));
check("a size or a count is not taken for a price", asks("mug under 12 oz", null, null) && asks("shelf less than 40 inches", null, null) && asks("game from 2 to 4 players", null, null) && asks("candle 40 hour", null, null) && find("mug under 12 oz").exact === "clay");
check("the price limits every result", find("candle under $19").exact === "vanilla" && find("anything under 10").exact === "oat,coal" && find("gift between 40 and 60 dollars").exact === "bath");
check("nothing at that price: the nearest ones are shown and the page can say why", find("candle under 5").relaxed && find("candle under 5").close.startsWith("vanilla,cedar") && find("candle under 5").exact === "" && requestLabel(readRequest("candle under 5"), money) === "up to $5");
check("on sale, in stock and cheap are understood", find("soap on sale").exact === "coal" && find("soap in stock").exact.split(",")[0] === "oat" && !has(find("soap in stock").exact, "coal") && find("cheap soap").exact.startsWith("oat") && requestLabel(readRequest("$10 to $20 on sale"), money).includes("on sale"));

// ---- with the buttons
check("the buttons stay strict for exact and close matches", find("cup", { category: "soap" }).close === "" && find("candle", { category: "candles", price: "0-19" }).exact === "vanilla" && find("sope", { inStock: true }).close.split(",").includes("coal") === false);
check("sorting applies inside each list", find("candle", { sort: "price-high" }).exact === "night,bath,lavender,cedar,vanilla" && find("kandle", { sort: "price-low" }).close.startsWith("vanilla,cedar"));

// ---- safety
check("odd input is harmless", ["", " ", ".*", "((((", "\\", "<b>", "constructor", "__proto__", "a".repeat(5000), "\u{1F381}", "$", "under", "between and"].every((q) => { try { findProducts(shop, { ...noFilters, query: q }); return true; } catch { return false; } }));
check("other alphabets are searched too", (() => { const list = [item("a", "\u9999\u85b0\u8721\u70db", "X", 5), item("b", "\u0421\u0432\u0435\u0447\u0430", "X", 5), item("c", "Cr\u00e8me br\u00fbl\u00e9e", "X", 5)]; const one = (q) => findProducts(list, { ...noFilters, query: q }).exact.map((p) => p.id).join(); return one("\u8721\u70db") === "a" && one("\u0441\u0432\u0435\u0447\u0430") === "b" && one("creme brulee") === "c"; })());
check("the store's own list is never changed", JSON.stringify(shop) === order);
const big = Array.from({ length: 2000 }, (_, i) => item(`big${i}`, `Item ${i} ${["oak", "pine", "brass", "linen"][i % 4]} ${(i * 7919).toString(36)}`, `Group ${i % 9}`, (i % 90) + 1, `Words ${(i * 104729).toString(36)} in a longer text`));
findProducts(big, { ...noFilters, query: "oak" });
const started = performance.now();
for (const q of ["brasss", "brasss lampp", "linnen under 20"]) findProducts(big, { ...noFilters, query: q });
check("2,000 products answer while typing", (performance.now() - started) / 3 < 150, `${Math.round((performance.now() - started) / 3)} ms`);
check("word helpers", stem("candles") === "candle" && stem("berries") === "berry" && stem("dresses") === "dress" && stem("glass") === "glass" && typoDistance("candel", "candle") === 1 && typoDistance("abc", "xyzabc") === 3);
check("the word lists hold plain single words", similarWords.known.every((word) => /^[a-z]+$/.test(word)));

// ---- the ways people really ask
check("\"gift under 30\" shows things under 30 as close matches, also with the price in words", ["gift under 30", "gift under thirty dollars", "present under 30"].every((q) => { const f = find(q); return f.exact === "" && !f.relaxed && has(f.close, "vanilla", "oat", "clay") && !has(f.close, "night"); }));
check("\"show me everything\" and its cousins show the whole store", ["show me everything", "Everything please!", "what do you have", "all your products", "show all products"].every((q) => find(q).exact.split(",").length === shop.length));
check("prices in words are read, and number words inside a name are left alone", asks("under twenty dollars", null, 20) && asks("under twenty-five", null, 25) && asks("between ten and thirty dollars", 10, 30) && asks("over a hundred and fifty", 150, null) && asks("dinner for two", null, null) && readRequest("dinner for two").words.includes("two") && asks("under five ten", null, null));
const choices = (id, name, titles) => ({ ...item(id, name, "Clothes", 40), variants: titles.map((title, i) => ({ id: `${id}${i}`, title, price: 40, available_quantity: 3, inventory_policy: "deny" })) });
const wear = [choices("black", "Black hoodie", ["Default"]), choices("both", "Zip hoodie", ["Black / S", "Gray / S"]), choices("only", "Plain hoodie", ["Black / S", "Black / M"]), choices("sock", "No show socks", ["Default"])];
const wearing = (query) => findProducts(wear, { ...noFilters, query }).exact.map((p) => p.id).join(",");
check("\"hoodie no black\" leaves out what only comes in black, and keeps what also comes in gray", ["hoodie no black", "hoodie not black", "hoodie without black", "hoodie but not in black"].every((q) => wearing(q) === "both"));
check("\"no show socks\" is still a name, and the wish is said back to the shopper", wearing("no show socks") === "sock" && requestLabel(readRequest("hoodie no black"), money) === "without black");

// ---- Spanish
const close = (query) => find(query).close;
check("Spanish words find English products, marked as close", has(close("vela"), "vanilla", "cedar", "lavender") && has(close("velas de vainilla"), "vanilla") && close("taza") === find("cup").close && has(close("jabones"), "oat", "coal") && has(close("camiseta"), "shirt") && has(close("anillo"), "ring") && find("vela").exact === "");
check("accents and small talk do not matter", close("hola, busco una vela por favor") === close("vela") && close("jab\u00f3n") === close("jabon") && has(close("regalo para mam\u00e1"), "night", "bath"));
check("Spanish price words are understood", asks("velas por menos de 20 d\u00f3lares", null, 20) && asks("velas hasta veinte", null, 20) && asks("algo entre 15 y 30 d\u00f3lares", 15, 30) && asks("de veinte a treinta y cinco dolares", 20, 35) && asks("m\u00e1s de cien d\u00f3lares", 100, null) && asks("no m\u00e1s de $1,200", null, 1200) && asks("menos de 19,99", null, 19.99) && asks("menos de 1.500 pesos", null, 1500));
check("\"treinta y cinco\" is one price, not a range, and sizes are still no price", asks("vela de treinta y cinco dolares", 26, 44) && asks("entre treinta y cinco y cincuenta dolares", 35, 50) && asks("estante de menos de 40 pulgadas", null, null) && asks("juego de 2 a 4 jugadores", null, null) && asks("cena para dos", null, null));
check("the Spanish price limits what is shown", close("velas menos de 19") === "vanilla" && find("algo de menos de 10 dolares").exact === "oat,coal" && has(close("regalo de menos de 30"), "vanilla", "oat", "clay") && !has(close("regalo de menos de 30"), "night"));
check("on sale, in stock, cheap and \"show me everything\" in Spanish", readRequest("jabon en oferta").onSale && readRequest("jabon disponible").inStock && readRequest("jabon barato").cheapFirst && ["mu\u00e9strame todo", "\u00bfqu\u00e9 tienen?", "todos los productos"].every((q) => find(q).exact.split(",").length === shop.length));
const inSpanish = [item("vela", "Vela de vainilla", "Velas", 18, "Cera de soya para el hogar"), item("jabon", "Jab\u00f3n de avena", "Jabones", 7, "Suave con la piel"), item("collar", "Collar de plata", "Joyer\u00eda", 55, "Hecho a mano"), item("pan", "Pan dulce", "Panader\u00eda", 4, "Con canela"), item("sin", "Galletas sin az\u00facar", "Panader\u00eda", 8), item("nuez", "Galletas de nuez", "Panader\u00eda", 9), item("luces", "Luces de navidad", "Decoraci\u00f3n", 25)];
const busca = (query) => { const found = findProducts(inSpanish, { ...noFilters, query }); return { exact: found.exact.map((p) => p.id).join(","), close: found.close.map((p) => p.id).join(",") }; };
check("a store written in Spanish: its own words match exactly, one or many", busca("jabones").exact === "jabon" && busca("luz").exact === "luces" && busca("velas").exact === "vela" && busca("collar de plata").exact === "collar");
check("a store written in Spanish is found with English words too", busca("candle").close === "vela" && busca("soap").close === "jabon" && busca("necklace").close === "collar" && busca("bread").close === "pan" && has(busca("cookies").close, "sin", "nuez"));
check("\"sin\" leaves things out, unless it is part of the name", busca("galletas sin nuez").exact === "sin" && busca("galletas sin azucar").exact === "sin" && (() => { const f = findProducts([item("b", "Black hoodie", "Clothes", 40), item("r", "Red hoodie", "Clothes", 40)], { ...noFilters, query: "sudadera que no sea negra" }); return f.exact.length === 0 && f.close.map((p) => p.id).join() === "r"; })());
const mixed = [item("dog", "Dog collar", "Pets", 12), item("silver", "Silver necklace", "Jewelry", 55), item("pan", "Cast iron pan", "Kitchen", 30), item("loaf", "Walnut bread", "Bakery", 9), item("cape", "Wool cape", "Clothes", 80), item("cap", "Baseball cap", "Clothes", 20), item("hay", "Timothy hay", "Pets", 15)];
const both = (query) => { const found = findProducts(mixed, { ...noFilters, query }); return [found.exact, found.close].map((list) => list.map((p) => p.id).join(",")).join("|"); };
check("words that exist in both languages keep their English meaning in an English store", both("collar") === "dog|" && both("pan") === "pan|" && both("necklace") === "silver|" && both("bread") === "loaf|" && both("timothy hay") === "hay|" && both("capes").startsWith("cape|"), JSON.stringify(["collar", "pan", "necklace", "bread", "timothy hay", "capes"].map(both)));
check("the two word lists do not overlap, and the Spanish one is plain words without accents", spanishWords.length > 150 && spanishWords.every((word) => /^[a-z]+$/.test(word) && !isListed(word)) && spanishSingular("jabones") === "jabon" && spanishSingular("luces") === "luz" && spanishSingular("capes") !== "cap", spanishWords.filter((word) => !/^[a-z]+$/.test(word) || isListed(word)).join());

// ---- the page
const code = ["src/lib/storeSearch.ts", "src/lib/storeSearchWords.ts", "src/lib/storeSearchSpanish.ts", "src/lib/useSpeechToText.ts", "src/components/store/StoreSearchBox.tsx"].map(read).join("\n");
check("a search costs nothing: no server call, no AI, no outside address", !/fetch\(|supabase|https?:\/\/|\.rpc\(|invoke\(/i.test(code));
const page = read("src/pages/PublicCommerceStorefront.tsx");
check("close matches are always labelled, and a button that hides everything can be lifted", page.includes("Close to what you asked for") && page.includes("Close matches for") && page.includes("These come closest.") && page.includes("Look in the whole store"));
const speech = read("src/lib/useSpeechToText.ts");
const box = read("src/components/store/StoreSearchBox.tsx");
check("the talk button hides where talking cannot work, starts only on a tap and stops when the page closes", /speech\.supported \? <button/.test(box) && /allowsFeature\("microphone"\)/.test(speech) && /onClick=\{speech\.listening \? speech\.stop : speech\.start\}/.test(box) && /now\?\.abort\(\)/.test(speech));
check("a refused microphone gets a plain message, a cancelled one gets none", speechProblem("not-allowed").includes("type instead") && speechProblem("aborted") === "" && speechProblem("network").length > 0);
check("the search text has a limit everywhere", maxQuery === 120 && box.includes("maxLength={maxQuery}") && box.includes("text.slice(0, maxQuery)"));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll store search checks passed.");
process.exit(failures ? 1 : 0);
