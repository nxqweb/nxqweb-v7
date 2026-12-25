// Sections made for one business (2026-12-25), offline: every kind and form lands in the real template pages, words are escaped, anything unknown is left out, and a site without such sections stays byte for byte as it was.
import fs from "node:fs";
import * as made from "../supabase/functions/_shared/site-sections.mjs";

let failures = 0;
const check = (name, ok, extra = "") => { if (!ok) failures += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${extra}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => fs.readFileSync(`templates/business-v2/${file}`, "utf8");
const pages = { home: read("index.html"), services: read("services.html"), about: read("about.html"), contact: read("contact.html") };
const css = read("sections.css");
const count = (text, part) => text.split(part).length - 1;
const { applySections, applySectionsToBase64, normalizeSections, sectionFilesFor, SECTION_KINDS, SECTION_SPOTS, SECTION_TONES } = made;

const words = {
  prices: { items: [{ name: "Half dozen", price: "$18", note: "Shucked to order" }, { name: "Dozen", price: "$34" }] },
  menu: { groups: [{ name: "Raw", items: [{ name: "Oysters", price: "$3" }] }] },
  packages: { items: [{ name: "Small", price: "$90", points: ["One hour"] }, { name: "Big", points: ["Two hours", "Pickup"] }] },
  steps: { items: [{ title: "Call", text: "Tell us the date." }, { title: "Eat", text: "We bring the cart." }] },
  questions: { items: [{ question: "Do you travel?", answer: "Yes, in the county." }, { question: "Do you bring ice?", answer: "Yes." }] },
  hours: { items: [{ days: "Friday", hours: "4 to 9" }] },
  people: { items: [{ name: "Ines", role: "Owner", text: "Shucks since 2012." }] },
  words: { text: "We only open what we would eat.", by: "Ines" },
  numbers: { items: [{ value: "12", label: "years" }, { value: "4", label: "farms" }] },
  included: { items: ["Ice", "Lemons", "Cleanup"] },
  places: { items: ["Marin", "Sonoma"] },
  story: { items: [{ when: "2012", text: "It began on a dock." }], by: "Ines" },
};
const all = Object.entries(SECTION_KINDS).flatMap(([kind, { looks }]) => looks.map((look) => ({ kind, look, tone: "calm", page: "home", after: "services", title: `Our ${kind}`, ...words[kind] })));

// ---- a site without them
check("no sections: every page stays the same, byte for byte, and no file is added", Object.entries(pages).every(([id, html]) => [undefined, null, [], "x", {}, [{ kind: "video" }]].every((v) => applySections(html, id, v) === html && sectionFilesFor(v).length === 0 && applySectionsToBase64("aGk=", id, v) === "aGk=")));
check("the template's own pages know nothing of them", Object.values(pages).every((html) => !/class="[^"]*\bmade\b|sections\.css/.test(html)));

// ---- every kind, every form
check("there is a sample here for every kind", same(Object.keys(words).sort(), Object.keys(SECTION_KINDS).sort()));
check("each of them is accepted and lands on the page once, whole", all.every((section) => { const html = applySections(pages.home, "home", [section]); return normalizeSections([section]).length === 1 && count(html, 'class="section-shell made"') === 1 && html.includes(`data-kind="${section.kind}" data-look="${section.look}"`) && count(html, "./sections.css") === 1 && count(html, "<section") === count(html, "</section>") && !/undefined|\[object/.test(html.slice(html.indexOf('id="made-1"'), html.indexOf('id="made-1"') + 2500)); }));
check("the page around them stays as it was", all.every((section) => { const html = applySections(pages.home, "home", [section]); return html.replace(/ {6}<section class="section-shell made"[\s\S]*?\n {6}<\/section>\n/, "").replace('    <link rel="stylesheet" href="./sections.css" />\n', "") === pages.home; }));
check("every form has rules in the style sheet, or is the plain form of its kind (open and folded questions have page code of their own)", Object.entries(SECTION_KINDS).every(([kind, { looks }]) => kind === "questions" ? css.includes(".made-folds") && css.includes(".made-asked") : looks.filter((look) => !css.includes(`[data-look="${look}"]`)).length <= 1), Object.entries(SECTION_KINDS).map(([k, { looks }]) => `${k}:${looks.filter((l) => !css.includes(`[data-look="${l}"]`))}`).join(" "));
check("the style sheet touches nothing outside these sections and loads nothing", css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((rule) => rule.split("{").slice(0, -1).pop()?.trim()).filter((s) => s && !s.startsWith("@")).every((selector) => selector.split(/,(?![^(]*\))/).every((one) => /\.made\b/.test(one))) && !/@import|url\(|https?:/.test(css));

// ---- places
check("each spot on the home page works, in order", SECTION_SPOTS.every((after) => { const html = applySections(pages.home, "home", [{ ...all[0], after }]); return count(html, 'id="made-1"') === 1; }));
check("on the other pages they come before the last band", ["services", "about"].every((page) => { const html = applySections(pages[page], page, [{ ...all[0], page }]); return html.indexOf('id="made-1"') > 0 && html.indexOf('id="made-1"') < html.indexOf("cta-band"); }));
check("a section for one page never shows on another", applySections(pages.about, "about", [all[0]]) === pages.about && applySections(pages.contact, "contact", [all[0]]) === pages.contact);
check("a page that is not what we expect comes back untouched", ["./a11y.css", 'id="services"', '<section class="hero section-shell">'].every((gone) => { const broken = pages.home.replace(gone, "x"); return applySections(broken, "home", [all[0], { ...all[0], after: "opening" }]) === broken; }));

// ---- the last words
const closing = { kind: "closing", title: "Hungry yet?", text: "Tell us the date.", button: "Book the cart" };
const closed = Object.fromEntries(Object.entries(pages).map(([id, html]) => [id, applySections(html, id, [closing])]));
check("closing words replace the template's on Home and About, and the button says the same thing on every page that has it", [closed.home, closed.about].every((h) => h.includes("<h2>Hungry yet?</h2>") && h.includes("<p>Tell us the date.</p>")) && !closed.services.includes("Hungry yet?") && Object.entries(closed).every(([id, h]) => !pages[id].includes('id="band-cta"') || /id="band-cta"[^>]*>Book the cart</.test(h)));
check("closing words alone need no extra file", sectionFilesFor([closing]).length === 0 && !closed.home.includes("sections.css"));
check("a dollar sign in the words is only a dollar sign", applySections(pages.home, "home", [{ ...closing, title: "$& $1 off", text: "From $1", button: "Get $1" }]).includes("<h2>$&amp; $1 off</h2>") && applySections(pages.home, "home", [{ ...all[0], title: "$' and $&" }]).includes("$&#39; and $&amp;"));

// ---- nothing unchecked gets through
check("quotes and signs are escaped", applySections(pages.home, "home", [{ ...all[0], title: `Tom & "Jo's"` }]).includes("Tom &amp; &quot;Jo&#39;s&quot;"));
check("tags, links and too long words drop the section", ["<b>x</b>", "see https://a.b", "javascript:x", "www.a.b", "x".repeat(81)].every((title) => normalizeSections([{ ...all[0], title }]).length === 0));
check("a half filled section is left out", normalizeSections([{ kind: "prices", title: "Prices", items: [{ name: "Only one", price: "$1" }] }, { kind: "steps", title: "Steps", items: "no" }, { kind: "constructor", title: "x" }, null, 4]).length === 0);
check("unknown forms, tones and places fall back to safe ones", (() => { const [s] = normalizeSections([{ ...all[0], look: `"><x`, tone: "loud", page: "admin", after: "../x" }]); return s.look === SECTION_KINDS.prices.looks[0] && s.tone === SECTION_TONES[0] && s.page === "home" && s.after === "services"; })());
check("there are never more than the limit", normalizeSections(Array.from({ length: 30 }, () => all[0])).length === made.MAX_SECTIONS);
check("checked twice is the same as checked once", same(normalizeSections(normalizeSections(all)), normalizeSections(all)));
check("the builder's saved form gives the same page", Buffer.from(applySectionsToBase64(Buffer.from(pages.home).toString("base64"), "home", [all[0], closing]), "base64").toString() === applySections(pages.home, "home", [all[0], closing]));

console.log(failures ? `\n${failures} failed.` : "\nAll site section checks passed.");
process.exit(failures ? 1 : 0);
