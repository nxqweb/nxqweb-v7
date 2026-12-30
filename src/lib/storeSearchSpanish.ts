// Spanish for the store search: the words shoppers use for products, and the small phrases around them ("menos de 30", "sin nueces", "en oferta").
// Works both ways: "vela" finds a candle in an English shop, and "candle" finds a "Vela de vainilla" in a Spanish one.
// Every word is lower case, singular and without accents (the search folds accents away before it looks anything up).

// The first word is the English one the word lists already know, or a plain English word; the rest is Spanish for it. Two genders are two words.
const words = [
  "gift regalo obsequio detalle", "mug taza tazon", "glass vaso copa", "bottle botella termo", "couch sillon", "rug alfombra tapete", "lamp lampara", "light luz", "blanket manta cobija frazada", "pillow almohada cojin", "curtain cortina",
  "picture cuadro foto", "poster cartel", "painting pintura", "art arte",
  "shirt camisa playera blusa", "tshirt camiseta playera", "hoodie sudadera", "sweater sueter", "jacket chaqueta chamarra", "coat abrigo", "pants pantalon", "jeans vaquero mezclilla", "skirt falda", "dress vestido", "shoe zapato", "sneaker tenis zapatilla", "boot bota", "sandal sandalia chancla", "hat sombrero", "cap gorra gorro",
  "bag bolsa bolso", "backpack mochila", "wallet cartera billetera", "sock calcetin", "scarf bufanda", "glove guante", "belt cinturon", "pajama pijama", "swimsuit banador", "apron delantal mandil", "sunglass gafas lentes",
  "jewelry joya joyeria bisuteria", "ring anillo sortija", "necklace gargantilla cadena", "earring arete pendiente zarcillo", "bracelet pulsera brazalete", "charm dije",
  "clothes ropa", "footwear calzado", "accessory accesorio", "furniture mueble", "decor decoracion adorno", "toy juguete", "tool herramienta", "drink bebida", "breakfast desayuno", "dessert postre", "bakery panaderia", "makeup maquillaje", "garden jardin", "kitchen cocina", "stationery papeleria", "electronics electronica",
  "candle vela veladora", "wax cera", "scent olor", "perfume colonia", "scented perfumado perfumada aromatico aromatica", "soap jabon", "lotion locion", "cream crema", "lipstick labial", "relaxing relajante", "sleep dormir", "bath bano", "towel toalla", "brush cepillo", "shampoo champu", "oil aceite", "incense incienso",
  "kid nino nina infantil", "baby bebe", "mom mama madre", "dad papa padre", "woman mujer dama", "man hombre caballero", "wife esposa", "husband esposo", "girl chica", "boy chico", "grandma abuela abuelita", "grandpa abuelo abuelito", "friend amigo amiga",
  "dog perro perrito", "cat gato gatito", "pet mascota", "leash correa",
  "cookie galleta", "candy dulce caramelo", "cake pastel torta", "bread bolillo", "coffee cafe", "juice jugo zumo", "water agua", "wine vino", "beer cerveza", "milk leche", "honey miel", "sugar azucar", "sauce salsa", "spicy picante", "nut nuez cacahuate", "cheese queso", "egg huevo", "meat carne", "beef res", "chicken pollo", "fish pescado", "shrimp camaron gamba", "rice arroz", "bean frijol", "fruit fruta", "apple manzana", "strawberry fresa", "lemon limon", "orange naranja", "cinnamon canela", "vanilla vainilla", "coconut coco", "jam mermelada", "vegan vegano vegana", "vegetable verdura", "organic organico organica",
  "phone telefono celular movil", "charger cargador", "headphone audifono auricular", "laptop portatil computadora", "tv televisor", "speaker altavoz bocina", "watch reloj", "clock reloj", "battery pila bateria",
  "bike bicicleta", "car coche carro", "knife cuchillo", "spoon cuchara", "fork tenedor", "plate plato", "bowl cuenco", "pot olla maceta", "skillet sarten", "tray bandeja charola", "basket canasta cesta", "box caja", "plant planta", "flower flor", "bouquet ramo", "seed semilla", "wreath corona guirnalda", "vase florero jarron", "mirror espejo", "frame marco", "ornament esfera",
  "table mesa", "chair silla", "bed cama", "shelf estante repisa", "desk escritorio", "bench banco", "stool taburete", "sheet sabana", "book libro", "notebook cuaderno libreta", "pen boligrafo pluma", "pencil lapiz", "marker marcador rotulador", "paper papel", "card tarjeta", "sticker calcomania pegatina", "keychain llavero", "puzzle rompecabezas", "game juego", "doll muneca", "ball pelota", "guitar guitarra",
  "handmade artesanal hecho", "large grande", "small pequeno pequena chico chica", "personalized personalizado personalizada", "wood madera", "leather cuero piel", "cotton algodon", "wool lana", "silk seda", "linen lino", "clay barro arcilla", "ceramic ceramica", "gold oro dorado dorada", "silver plata plateado plateada",
  "black negro negra", "white blanco blanca", "red rojo roja", "blue azul", "green verde", "yellow amarillo amarilla", "pink rosado rosada", "purple morado morada", "gray gris", "brown marron cafe", "lavender lavanda", "rose rosa", "soft suave", "new nuevo nueva", "christmas navidad navideno navidena", "birthday cumpleanos", "wedding boda",
].map((line) => line.split(" "));
// Words that are also everyday English ("frying pan", "dog collar"). They mean the Spanish thing only when the store has no product with
// the word itself, and the English word finds them only in a store that is written in Spanish ("necklace" must not bring up dog collars).
const shared = ["bread pan", "necklace collar", "salt sal", "tea te", "pink rosa", "large largo", "soup sopa", "sock media", "potato papa"].map((line) => line.split(" "));

const none: ReadonlySet<string> = new Set();
const pairUp = (lines: string[][]) => {
  const map = new Map<string, Set<string>>();
  const link = (from: string, to: string) => { if (from !== to) map.set(from, (map.get(from) || new Set<string>()).add(to)); };
  for (const [english, ...rest] of lines) for (const word of rest) { link(word, english); link(english, word); }
  return map;
};
const pairs = pairUp(words);
const sharedPairs = pairUp(shared);
const sharedSpanish = new Set(shared.map(([, word]) => word));
export const translations = (word: string): ReadonlySet<string> => pairs.get(word) || none;
export const sharedTranslations = (word: string, spanishStore: boolean): ReadonlySet<string> => (spanishStore || sharedSpanish.has(word) ? sharedPairs.get(word) || none : none);
export const spanishWords: string[] = [...new Set(words.flatMap(([, ...rest]) => rest))];

// "jabones" is "jabon", "flores" is "flor", "luces" is "luz". Only endings that leave no English word behind: "capes" must never become "cap". "" when it does not apply.
export function spanishSingular(word: string): string {
  if (word.length >= 5 && word.endsWith("ces")) return `${word.slice(0, -3)}z`;
  return /(?:.{3}(?:on|ar|al|in|ad|el|il)|..or)es$/.test(word) ? word.slice(0, -2) : "";
}

export const spanishFillers = ("una unos unas al lo le les se mi mis tu tus su sus nos este esta estos estas ese esa eso esto hay es son soy estoy estan ser sea "
  + "buscando busca buscamos quisiera quiere queremos gustaria necesita necesitamos comprar compro tienes tienen tiene venden vende muestrame ensename dame ver mostrar encontrar encuentro puedo puede "
  + "muy mas bien bonito bonita lindo linda bueno buena mejor cosa cosas tipo alguno alguna algun algunos algunas alguien todo todos toda todas como donde cual cuales quien hola gracias favor tambien pero sobre alrededor").split(" ");
// Only when the sentence is Spanish are its small words left out, so "timothy hay" stays a search for hay.
export const soundsSpanish = (text: string): boolean => /\b(?:una?|unos|unas|el|los|las|del|de|para|con|sin|por|que|algo|busco|buscando|quiero|quisiera|necesito|tienen?|tienes|venden|muestrame|ensename|hola|menos|hasta|entre|desde)\b/.test(text);

// ---------- phrases, turned into the English ones the search already reads
const small = "cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve".split(" ");
const values = new Map<string, number>([...small.map((word, i) => [word, i] as const), ["un", 1], ["treinta", 30], ["cuarenta", 40], ["cincuenta", 50], ["sesenta", 60], ["setenta", 70], ["ochenta", 80], ["noventa", 90],
  ["cien", 100], ["ciento", 100], ["doscientos", 200], ["trescientos", 300], ["cuatrocientos", 400], ["quinientos", 500], ["mil", 1000]]);
const anyNumber = [...values.keys()].sort((a, b) => b.length - a.length).join("|");
const said = `(?:${anyNumber})(?:\\s+(?:y\\s+)?(?:${anyNumber})\\b){0,4}`;
function sayNumber(phrase: string): string {
  let total = 0; let current = 0; let last = Infinity;
  for (const word of phrase.split(/\s+/)) {
    const value = values.get(word);
    if (value === undefined) continue; // "y"
    if (value === 1000) { total += (current || 1) * 1000; current = 0; last = Infinity; continue; }
    if (last <= value || last < 30) return phrase; // "cinco diez" is not one number
    current += value; last = value;
  }
  return String(total + current);
}
const n = `(?:[$\\u20ac]\\s*)?\\d[\\d,.]*|${said}`;
const digits = (value: string) => (/\d/.test(value) ? value.replace(/\.(?=\d{3}\b)/g, "").replace(/,(?=\d{2}$)/, ".") : sayNumber(value)); // "19,99" is 19.99, "1.500" is 1500
const money = "(\\s*(?:dolar(?:es)?|pesos?|euros?))?";
const coin = (value: string | undefined) => (!value ? "" : /euro/.test(value) ? " euros" : " dollars");
const range = (low: string, high: string, unit: string | undefined) => `from ${digits(low)} to ${digits(high)}${coin(unit)}`;
const phrases: [RegExp, (...parts: string[]) => string][] = [
  [new RegExp(`\\bentre\\s+(${n})${money}\\s+(?:y|a|hasta)\\s+(${n})\\b${money}`, "gu"), (_, low, first, high, second) => range(low, high, second || first)],
  [new RegExp(`\\b(?:desde|de)\\s+(${n})${money}\\s+(?:a|hasta)\\s+(${n})\\b${money}`, "gu"), (_, low, first, high, second) => range(low, high, second || first)], // "de treinta y cinco" is 35, not 30 to 5
  [new RegExp(`\\b(?:(?:por\\s+)?(?:menos|debajo|abajo)\\s+de|no\\s+mas\\s+de|hasta|(?:como\\s+)?maximo(?:\\s+de)?)\\s+(${n})\\b${money}`, "gu"), (_, value, unit) => `under ${digits(value)}${coin(unit)}`],
  [new RegExp(`\\b(?:(?:mas|arriba|encima)\\s+de|desde|a\\s+partir\\s+de|(?:como\\s+)?minimo(?:\\s+de)?|(?:al|por\\s+lo)\\s+menos)\\s+(${n})\\b${money}`, "gu"), (_, value, unit) => `over ${digits(value)}${coin(unit)}`],
  [new RegExp(`(?<![\\p{L}\\d])(${n})\\s*(dolar(?:es)?|pesos?|euros?)\\b`, "gu"), (_, value, unit) => `${digits(value)}${coin(unit)}`],
  [/\b(?:en|con|de)\s+(?:oferta|descuento|rebaja|promocion)\b|\brebajad[oa]s?\b/gu, () => " on sale "],
  [/\ben\s+(?:existencia|stock)\b|\bdisponibles?\b/gu, () => " in stock "],
  [/\bno\s+(?:muy|tan)\s+car[oa]s?\b|\bmenos\s+car[oa]s?\b|\b(?:barat[oa]s?|baratit[oa]s?|economic[oa]s?)\b/gu, () => " cheap "],
  [/\b(?:que\s+no\s+(?:sean?|tengan?|lleven?)|sin|excepto|menos)\s+(?:(?:de|el|la|los|las|color|nada\s+de)\s+)*(?=\p{L})/gu, () => "without "],
];
const everything = /^(?:(?:hola|por favor|quiero|quisiera|puedo|me|ver|muestrame|ensename|mostrar|dame)\s+)*(?:todo(?: lo que (?:tienen|tienes|venden|hay))?|todos (?:los|sus|tus) productos|que (?:tienen|tienes|venden|hay)|(?:los|sus) productos)(?:\s+por favor)*$/;

/** The same sentence with its Spanish phrases said the way the search reads them. Anything else stays as it was. Expects folded text. */
export function readSpanish(text: string): string {
  if (everything.test(text.replace(/[^\p{L}\p{N}]+/gu, " ").trim())) return "everything";
  let result = text;
  for (const [phrase, english] of phrases) result = result.replace(phrase, english as (...parts: string[]) => string);
  return result;
}
