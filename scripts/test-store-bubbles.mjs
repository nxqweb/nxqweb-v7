// Offline test: the "bubbles" store design. It belongs to one shop, never leaks into another, never hides a product, and treats every kind of photo safely.
// The look itself is checked in a real browser by scripts/manual/store-bubbles-e2e.mjs.
import fs from "node:fs";
let failures = 0;
const check = (name, ok, detail = "") => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const read = (file) => fs.readFileSync(file, "utf8");
const { storeDesignFor } = await import("../src/lib/storeDesigns.ts");
const { planPhoto, fitInBubble, findFlame, bubbleSeed } = await import("../src/lib/bubblePhoto.ts");

// ---- whose design it is
const shopLogo = "/brand/light-of-the-world-logo-v2.webp";
check("a look gets it only by name; the shop it was made for shows the normal page again", storeDesignFor({ logo: shopLogo }) === null && storeDesignFor({ design: "bubbles", logo: "/brand/other.png" }) === "bubbles");
check("every other look, unknown name or odd value keeps the normal page", [null, undefined, 5, "x", [], {}, { design: "x" }, { design: ["bubbles"] }, { logo: "/brand/other.png" }, { logo: "constructor" }, { logo: 5 }].every((row) => storeDesignFor(row) === null));

// ---- photos: painted by hand, one number per pixel is enough
const picture = (w, h, color) => { const data = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) data.set([...color(x, y), 255].slice(0, 4), (y * w + x) * 4); return { width: w, height: h, data }; };
const inside = (x, y, l, t, r, b) => x >= l && x < r && y >= t && y < b;
const plain = picture(100, 100, (x, y) => (inside(x, y, 30, 20, 70, 80) ? [170, 40, 80] : [255, 255, 255]));
const floating = planPhoto(plain);
check("a product on a plain background floats alone, cut close", floating.mode === "float" && Math.abs(floating.box.left - 30) <= 2 && Math.abs(floating.box.bottom - 80) <= 2 && plain.data[3] === 0);
const unchanged = (img, plan) => { const before = new Uint8ClampedArray(img.data); const result = plan(img); return [result.mode, before.every((v, i) => v === img.data[i])]; };
check("a normal photo with a busy background fills the bubble, untouched", unchanged(picture(100, 100, (x, y) => [x * 2, y * 2, 120]), planPhoto).join() === "fill,true");
check("a product that runs out of the photo is not floated (it would show a straight cut)", unchanged(picture(100, 100, (x, y) => (inside(x, y, 30, 40, 70, 100) && !inside(x, y, 0, 99, 0, 100) ? [170, 40, 80] : [255, 255, 255])), planPhoto).join() === "fill,true");
const faint = () => picture(100, 100, (x, y) => (inside(x, y, 20, 20, 80, 80) ? (x === 20 || x === 79 || y === 20 || y === 79 ? [180, 180, 180] : [250, 250, 250]) : [255, 255, 255]));
const pale = faint(); const paleMode = planPhoto(pale).mode;
check("a nearly white product never loses its middle", (paleMode === "fill" || paleMode === "float") && pale.data[(50 * 100 + 50) * 4 + 3] === 255, paleMode);
const shadowed = picture(100, 100, (x, y) => { if (inside(x, y, 30, 20, 70, 80)) return [170, 40, 80]; const far = x >= 70 && y >= 60 && y < 80 ? x - 70 : 99; const v = far < 24 ? 180 + far * 3 : 255; return [v, v, v]; });
planPhoto(shadowed);
const at = (img, x, y) => [...img.data.slice((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)];
check("the soft shadow of a product shot becomes real see-through shadow, and the product keeps its color", at(shadowed, 78, 70)[3] > 10 && at(shadowed, 78, 70)[3] < 130 && at(shadowed, 78, 70)[0] < 90 && at(shadowed, 50, 50).join() === "170,40,80,255", String(at(shadowed, 78, 70)));
const grey = picture(100, 100, (x, y) => (inside(x, y, 25, 25, 75, 75) ? [205, 205, 205] : [255, 255, 255]));
planPhoto(grey);
check("a grey product does not melt into a shadow", at(grey, 50, 50).join() === "205,205,205,255");
check("odd sizes never throw", planPhoto({ width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }).mode === "fill" && fitInBubble(0, 0, "fill").join() === "1,1");
const [fw, fh] = fitInBubble(300, 100, "float"); const [cw, ch] = fitInBubble(300, 100, "fill");
check("a floating product stays inside the glass, a filling photo covers it", Math.hypot(fw, fh) < 1 && Math.min(cw, ch) >= 1 && Math.abs(fw / fh - 3) < 1e-9 && Math.abs(cw / ch - 3) < 1e-9);

// ---- the burning logo
const candle = picture(100, 100, (x, y) => (inside(x, y, 45, 10, 55, 30) ? [250, 190, 20] : inside(x, y, 30, 30, 70, 80) ? [230, 30, 90] : [255, 255, 255]));
const flame = findFlame(candle);
check("the flame of a candle logo is found, standing on its foot", flame && Math.abs(flame.x - 0.5) < 0.02 && Math.abs(flame.y - 0.7) < 0.02 && Math.abs(flame.tall - 0.2) < 0.02, JSON.stringify(flame));
check("a logo without a flame, or one that is mostly yellow, stays still", findFlame(picture(100, 100, () => [20, 40, 90])) === null && findFlame(picture(100, 100, () => [250, 190, 20])) === null);
check("every product moves in its own way, always the same", bubbleSeed("a") === bubbleSeed("a") && bubbleSeed("a") !== bubbleSeed("b") && bubbleSeed("") >= 0 && bubbleSeed("x".repeat(90)) < 1);

// ---- the page
const page = read("src/pages/PublicCommerceStorefront.tsx"); const card = read("src/components/store/StoreProductCard.tsx"); const css = read("src/styles/store-bubbles.css");
const bubble = read("src/components/store/bubbles/StoreBubble.tsx"); const engine = read("src/components/store/bubbles/engine.ts");
check("the drawing code is only fetched by a shop with this design", /import\("\.\/engine"\)/.test(bubble) && ![page, card, bubble, read("src/components/store/bubbles/StoreBubbleSky.tsx"), read("src/components/store/bubbles/StoreBubbleStage.tsx")].some((text) => /from "[^"]*(engine|glsl)"/.test(text)));
check("the real photo is always in the page under the glass, and hidden only when the glass draws it", /\{src \? <img src=\{src\}/.test(bubble) && /\[data-state="live"\] > img \{ visibility: hidden; \}/.test(css) && /onReady\(Boolean\(inside\)\)/.test(engine));
check("adding always reaches the cart: the wait for the pop uses the newest cart and is skipped when less motion is asked for", /newestAdd\.current\(product, variant\)/.test(card) && /prefers-reduced-motion: reduce/.test(card));
check("motion stops for reduced motion, hidden tabs and slow devices", /prefers-reduced-motion/.test(engine) && /document\.hidden/.test(engine) && /still = true/.test(engine) && /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation: none !important/.test(css));
check("the checkout stays calm and a shop's own background picture wins over the sky", /bubbles && !branding\?\.background && !checkingOut && !thanks \? <StoreBubbleSky/.test(page));
const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@keyframes [\w-]+ \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").match(/[^{}]+(?=\{)/g).map((s) => s.trim()).filter((s) => s && !s.startsWith("@")).flatMap((s) => s.split(",").map((x) => x.trim()));
check("every style belongs to this design or to its own parts, so no other store changes", selectors.every((s) => s.includes(".store-theme") && /data-design="bubbles"|store-bubble|store-stage|store-shelf/.test(s)), selectors.find((s) => !/data-design="bubbles"|store-bubble|store-stage|store-shelf/.test(s)));
check("About and Contact are in the menu only when there is something to jump to", /\{aboutShown \? <><a href="#store-about">/.test(page) && /id=\{infoShown \? undefined : "store-about"\}/.test(page));
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll store bubble checks passed (offline).");
process.exit(failures ? 1 : 0);
