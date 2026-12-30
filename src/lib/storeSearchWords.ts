// Everyday words shoppers use for the same thing. Add a line when a shop needs one; every word is the singular, lower case form.
// Spanish lives in storeSearchSpanish.ts and is joined on below.
// alike: each word finds all the others. kinds: the first word finds the rest, not the other way round ("jewelry" finds rings, "ring" does not find necklaces).
import { spanishWords, translations } from "./storeSearchSpanish.ts";

const alike = [
  "gift present", "mug cup", "glass tumbler", "bottle flask thermos", "couch sofa loveseat", "rug carpet mat", "lamp light lantern", "blanket throw quilt", "pillow cushion", "curtain drape", "picture photo print poster", "painting art artwork",
  "shirt tee tshirt", "hoodie sweatshirt", "sweater jumper pullover cardigan", "pants trousers slacks", "sneaker trainer shoe", "hat cap beanie", "bag tote purse handbag", "backpack rucksack", "wallet billfold", "sock stocking", "scarf shawl", "glove mitten", "coat jacket", "swimsuit bikini", "pajama pyjama pj",
  "jewelry jewellery", "necklace pendant", "earring stud", "bracelet bangle",
  "candle wax", "scent smell fragrance aroma perfume", "scented fragranced aromatic", "soap wash cleanser", "lotion moisturizer cream", "lipstick lip", "relax relaxing calm calming soothing", "sleep night bedtime",
  "kid child children toddler", "baby infant newborn", "mom mother mum mommy", "dad father daddy", "wife woman women lady", "husband man men", "girl daughter", "boy son", "grandma grandmother nana", "grandpa grandfather",
  "dog puppy", "cat kitten", "pet animal", "leash lead", "treat snack", "toy plaything",
  "cookie biscuit", "candy sweet", "dessert pastry", "soda pop", "coffee espresso", "fry fries", "burger hamburger cheeseburger", "sandwich sub hoagie", "spicy hot", "vegan plantbased", "veggie vegetarian vegetable", "beef steak", "shrimp prawn",
  "cellphone phone smartphone", "charger cable", "headphone earphone earbud headset", "laptop notebook", "tv television",
  "bike bicycle", "car auto vehicle", "wrench spanner", "trash garbage", "plant houseplant", "pot planter", "flower bouquet floral", "seed seedling", "grill bbq barbecue", "knife blade",
  "handmade handcrafted homemade artisan", "big large huge xl", "small little mini tiny", "personalized custom customized engraved", "waterproof waterresistant", "wood wooden timber", "sticker decal", "journal notebook diary", "pen marker", "card postcard", "keychain keyring",
  "gray grey silver", "purple violet lavender lilac", "red crimson burgundy maroon", "blue navy teal turquoise", "beige tan cream ivory", "green sage olive", "gold golden", "colorful rainbow multicolor",
].map((line) => line.split(" "));

const kinds = [
  "jewelry necklace ring bracelet earring pendant anklet brooch charm", "jewellery necklace ring bracelet earring pendant anklet brooch charm",
  "clothes shirt tee dress pants jeans skirt hoodie sweater jacket coat short sock", "clothing shirt tee dress pants jeans skirt hoodie sweater jacket coat short sock", "outfit shirt dress pants skirt set",
  "footwear shoe boot sandal sneaker slipper", "shoe boot sandal sneaker slipper heel loafer", "accessory hat bag belt scarf glove wallet sunglass keychain",
  "furniture chair table sofa couch desk shelf bed bench stool dresser", "seat chair stool bench sofa couch", "decor vase candle frame print pillow mirror wreath lamp rug", "decoration vase candle frame print pillow mirror wreath lamp ornament", "bedding sheet blanket pillow quilt duvet comforter",
  "kitchen mug cup bowl plate pan pot knife spoon apron", "dish plate bowl", "drink coffee tea juice soda water smoothie lemonade beer wine", "beverage coffee tea juice soda water smoothie lemonade beer wine", "breakfast pancake waffle egg bagel toast omelet", "dessert cake cookie pie brownie cupcake ice donut", "bakery bread cake cookie pie muffin croissant",
  "skincare lotion serum cream cleanser soap scrub balm", "makeup lipstick mascara blush foundation eyeliner", "bath soap bomb towel scrub salt", "spa candle soap scrub bath oil",
  "bedtime bed lavender pajama blanket pillow", "stationery card notebook journal pen sticker", "electronics phone charger headphone speaker laptop camera", "tool hammer drill wrench screwdriver saw", "toy puzzle doll game plush ball", "garden plant seed pot planter hose shovel", "gift set card basket box",
].map((line) => line.split(" "));

const alikeMap = new Map<string, Set<string>>();
for (const group of alike) for (const word of group) alikeMap.set(word, new Set([...(alikeMap.get(word) || []), ...group.filter((other) => other !== word)]));
const kindMap = new Map(kinds.map(([word, ...rest]) => [word, new Set(rest)] as const));
const english = [...new Set([...alikeMap.keys(), ...kindMap.keys()])];
// A Spanish word also finds what its English word finds ("taza" finds cups, "ropa" finds shirts), and the other way round.
for (const word of spanishWords) {
  const others = [...translations(word)].flatMap((own) => [...(alikeMap.get(own) || [])]);
  if (others.length) alikeMap.set(word, new Set(others));
}
for (const word of english) for (const other of [...(alikeMap.get(word) || [])]) for (const spanish of translations(other)) alikeMap.get(word)!.add(spanish);
for (const rest of kindMap.values()) for (const word of [...rest]) for (const spanish of translations(word)) rest.add(spanish);
for (const word of spanishWords) {
  const rest = [...translations(word)].flatMap((own) => [...(kindMap.get(own) || [])]);
  if (rest.length) kindMap.set(word, new Set(rest));
}
const listed = new Set([...english, ...kinds.flat()]);
const none: ReadonlySet<string> = new Set();

export const similarWords = Object.assign((word: string): ReadonlySet<string> => alikeMap.get(word) || none, { known: [...new Set([...english, ...spanishWords])] });
export const kindsOf = (word: string): ReadonlySet<string> => kindMap.get(word) || none;
// Spelled right, so never read as a typo of another word on the lists: "plate" is not a misspelled "plata".
export const isListed = (word: string): boolean => listed.has(word);
