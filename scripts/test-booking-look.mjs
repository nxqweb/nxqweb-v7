// Offline test (2026-12-22): a client's own look for their public booking page. The heart of it is DRIFT: the booking page must use the website's palettes, fonts and choices, and the database draft
// must accept exactly what the screen can save. Planted-bug controls included. The real-browser half is scripts/manual/booking-look-e2e.mjs.
import fs from "node:fs";
import { bookingPalettes, TARGET } from "./build-booking-palettes.mjs";
import { draftFromLook, finishLook, LOGO_TEXT_MAX, lookAttributes, lookFromWebsite, lookStyle, newDraft, normalizeBookingLook, safeLogo } from "../src/lib/bookingLook.ts";
import { DESIGN_FIELDS, LOGO_SPOTS } from "../supabase/functions/_shared/design-mixer.mjs";
import { SITE_THEME_KEYS } from "../supabase/functions/_shared/site-options.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (path) => fs.readFileSync(path, "utf8");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const LOGO = "data:image/png;base64,iVBORw0KGgo=";
const good = { theme_key: "warm_earth", color_mode: "light", logo_spot: "badge", logo_size: "large", opening: "block", services: "tiles", fonts: "classic", corners: "round", brand_color: "#7a1f3d", logo: LOGO };

// ---- palettes, lettering and corners come from the website template ----
check("the booking palettes file is what the website template gives today (else: node scripts/build-booking-palettes.mjs)", read(TARGET) === bookingPalettes());
check("control: a changed website color is noticed", (() => { const styles = read("templates/business-v2/styles.css").replace(/\/\*[\s\S]*?\*\//g, ""); return styles.includes("--bg: #1c1410") && bookingPalettes(styles.replace("--bg: #1c1410", "--bg: #1c1411")) !== read(TARGET); })());
const palettes = read(TARGET);
check("every theme, font pair and corner shape has its rule", SITE_THEME_KEYS.filter((key) => key !== "midnight_blue").every((key) => palettes.includes(`.booking-look[data-theme="${key}"]`)) && DESIGN_FIELDS.fonts.options.every((o) => palettes.includes(`.booking-look[data-fonts="${o.value}"]`)) && DESIGN_FIELDS.corners.options.every((o) => palettes.includes(`.booking-look[data-corners="${o.value}"]`)));
check("every font file it names exists", [...palettes.matchAll(/url\("\.\.\/\.\.\/([^"]+)"\)/g)].length === 9 && [...palettes.matchAll(/url\("\.\.\/\.\.\/([^"]+)"\)/g)].every((m) => fs.existsSync(m[1])));
check("nothing in it can touch another page: every rule needs .booking-look", palettes.split("\n").filter((line) => line && !/^(\/\*|@font-face)/.test(line)).every((line) => line.startsWith(".booking-look")));

const css = read("src/styles/booking-look.css");
const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
check("the layout file covers every opening, service layout and logo spot", DESIGN_FIELDS.opening.options.every((o) => bare.includes(`[data-opening="${o.value}"]`)) && ["list", "tiles", "cards"].every((v) => bare.includes(`[data-services="${v}"]`)));
check("the only fixed colors are the two logo plates, the same two the website uses", (() => { const page = bare.slice(0, bare.indexOf(".panel.booking-look-card")); return same([...new Set(page.match(/#[0-9a-f]{3,8}\b/gi))], ["#f6f7fb", "#0b1220"]); })());
check("a preview on the owner's screen cannot recolor that screen", read("src/styles/storefront-theme.css").includes("body:has(.store-theme:not([data-preview]))") && !/body:has\(\.store-theme\)/.test(read("src/styles/storefront-theme.css")) && /data-preview=\{as === "main" \? undefined : ""\}/.test(read("src/components/BookingFrame.tsx")));

// ---- the look itself ----
check("a complete look is accepted as it is", same(normalizeBookingLook(good), good));
const broken = [null, undefined, "x", [], {}, { ...good, theme_key: "pink" }, { ...good, color_mode: "both" }, { ...good, logo_spot: "ceiling" }, { ...good, opening: "" }, { ...good, services: undefined }, { ...good, fonts: "comic" }, { ...good, corners: 3 }];
check("anything unknown or missing means the standard page, never half a look", broken.every((value) => normalizeBookingLook(value) === null));
check("a bad color or logo is dropped and the rest is kept", same(normalizeBookingLook({ ...good, brand_color: "red;}", logo: "https://example.com/x.png" }), { ...good, brand_color: "", logo: "" }));
check("only a small picture of ours can be a logo", safeLogo(LOGO) === LOGO && ["data:image/svg+xml;base64,AAAA", "javascript:alert(1)", 'data:image/png;base64,AA" onerror="x', `data:image/png;base64,${"A".repeat(LOGO_TEXT_MAX)}`, 5].every((x) => safeLogo(x) === ""));

const names = ["Luna Hair", "Rivera Barbers", "Oak Dental", "Marta's Nails", "Blue Drain Co", "North Yoga", "Chico Tattoo", "Paws and Claws"];
const mixes = names.map((name) => finishLook({ ...newDraft(), logo: LOGO }, name));
check("a mix is always complete, and saving it changes nothing", mixes.every((look) => same(normalizeBookingLook(look), look)));
check("different businesses get different mixes, the same business always the same one", new Set(mixes.map((m) => JSON.stringify(m))).size === names.length && same(finishLook({ ...newDraft(), logo: LOGO }, names[0]), mixes[0]));
check("a choice the owner made is never changed", same(finishLook(draftFromLook(good), "Any Name"), good));
check("\"Match my website\" copies the website's own choices", (() => { const design = { logo_size: "small", opening: "type", services: "list", fonts: "sharp", corners: "sharp", sections: ["about"], brand_color: "#1f7a4d" }; const look = lookFromWebsite({ theme_key: "ocean_blue", color_mode: "dark", logo_spot: "bar_right", design }, "Luna"); return look && look.theme_key === "ocean_blue" && look.color_mode === "dark" && look.logo_spot === "bar_right" && look.opening === "type" && look.fonts === "sharp" && look.brand_color === "#1f7a4d" && look.logo === ""; })());
check("a website from before the mixer still gives a full look; no website gives none", normalizeBookingLook(lookFromWebsite({ theme_key: "bold_red" }, "Luna")) !== null && lookFromWebsite(null, "Luna") === null && lookFromWebsite({}, "Luna") === null);
check("an own color becomes a full palette for the chosen mode, a theme needs none", lookStyle(good)?.["--button-start"] === "#7a1f3d" && lookStyle({ ...good, color_mode: "dark" })?.["--bg"] !== lookStyle(good)?.["--bg"] && lookStyle({ ...good, brand_color: "" }) === undefined);
check("without a logo the page has no logo spot to leave room for", lookAttributes({ ...good, logo: "" })["data-logo-spot"] === undefined && lookAttributes(good)["data-logo-spot"] === "badge");

// ---- the page ----
const page = read("src/pages/PublicBooking.tsx");
const frame = read("src/components/BookingFrame.tsx");
check("a look that cannot be read never stops the booking page", /gateway\.look\?\.\(slug\)\.catch\(\(\) => null\) \?\? null/.test(page));
check("without a look the page is the one it always was", /if \(!look\) return \(\s*<Root className="nxq-page store-theme"><section className="portal-shell booking-shell">\s*<div className="panel-title"><CalendarCheck size=\{24\} \/><div><h1>\{name\}<\/h1>/.test(frame) && /\{look \? <BookingServiceChoices/.test(page) && /<select id="book-service"/.test(page));
check("the preview cannot be clicked, typed in or read twice", /<div aria-hidden="true" inert/.test(read("src/components/BookingLookCard.tsx")));
check("the owner's card only shows once the database part is connected", /\{gateway\.look \? <BookingLookCard/.test(read("src/pages/ClientBooking.tsx")));

// ---- the database draft accepts exactly what the screen can save ----
const sqlPath = ["docs/drafts/migrations/46_booking_page_look.sql", ...fs.readdirSync("supabase/migrations").filter((f) => /_booking_page_look\.sql$/.test(f)).map((f) => `supabase/migrations/${f}`)].find((p) => fs.existsSync(p));
const sql = read(sqlPath);
const listOf = (text, key) => (new RegExp(`look->>'${key}' = any \\(array\\[([^\\]]*)\\]`).exec(text)?.[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, "")).sort();
const wanted = { theme_key: SITE_THEME_KEYS, color_mode: ["light", "dark"], logo_spot: LOGO_SPOTS, ...Object.fromEntries(["logo_size", "opening", "services", "fonts", "corners"].map((field) => [field, DESIGN_FIELDS[field].options.map((o) => o.value)])) };
const sqlDrift = (text) => Object.entries(wanted).filter(([key, values]) => !same(listOf(text, key), [...values].sort())).map(([key]) => key);
check("the database knows exactly the same choices as the mixer", sqlDrift(sql).length === 0, sqlDrift(sql).join(","));
check("control: a choice missing from the database is noticed", same(sqlDrift(sql.replace("'photo',", "")), ["opening"]));
check("the biggest logo is the same size on both sides, and the look has the same ten parts", sql.includes(`> ${LOGO_TEXT_MAX}`) && Object.keys(good).length === 10 && sql.includes("count(*) = 10") && Object.keys(good).every((key) => sql.includes(`'${key}'`)));
check("visitors can only read the look of a page that is open", /w\.public_enabled and w\.status = 'ready' and public\.nxq_booking_client_ok\(w\.client_id\)/.test(sql) && /revoke all on function public\.save_my_booking_look\(jsonb\) from public, anon;/.test(sql) && !/grant execute on function public\.save_my_booking_look\(jsonb\) to anon/.test(sql));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll booking look checks passed (offline).");
process.exit(failures ? 1 : 0);
