// Sections made for one business: a kit of twelve kinds, each with a few forms, filled with plain words. The designer (an AI, or a person) only picks a kind, a form and the words; the page code below is ours,
// everything is escaped, and anything unknown is left out. Pure functions, no network. A site without such sections stays exactly as it was, byte for byte.
// Path: the picked design -> plan.custom_sections -> build-business-website writes them into the saved pages; the portal's preview uses the same functions. Styles: templates/business-v2/sections.css.
const line = (max, needed = true) => ({ type: "line", max, needed });
const list = (item, min, max) => ({ type: "list", item, min, max });
export const SECTION_KINDS = Object.freeze({
  prices: { note: "what things cost, only prices the client gave", looks: ["list", "board", "tags"], fields: { items: list({ name: line(60), price: line(24), note: line(110, false) }, 2, 12) } },
  menu: { note: "food, drinks or treatments in groups", looks: ["columns", "card"], fields: { groups: list({ name: line(40), items: list({ name: line(60), price: line(24, false), note: line(110, false) }, 1, 10) }, 1, 5) } },
  packages: { note: "two to four bundles to choose from", looks: ["cards", "compare"], fields: { items: list({ name: line(40), price: line(24, false), points: list(line(80), 1, 7) }, 2, 4) } },
  steps: { note: "how it goes from the first call to the end", looks: ["path", "row", "zigzag"], fields: { items: list({ title: line(50), text: line(180) }, 2, 6) } },
  questions: { note: "real questions customers ask, with answers", looks: ["open", "fold"], fields: { items: list({ question: line(110), answer: line(320) }, 2, 8) } },
  hours: { note: "opening hours", looks: ["table", "band"], fields: { items: list({ days: line(40), hours: line(40) }, 1, 7) } },
  people: { note: "the team, only people the client named", looks: ["cards", "lines"], fields: { items: list({ name: line(50), role: line(60, false), text: line(200, false) }, 1, 8) } },
  words: { note: "one strong sentence, the thing this business stands for", looks: ["big", "side"], fields: { text: line(200), by: line(60, false) } },
  numbers: { note: "two to four true numbers", looks: ["tall", "strip"], fields: { items: list({ value: line(14), label: line(60) }, 2, 4) } },
  included: { note: "what comes with every job", looks: ["split", "ticks"], fields: { items: list(line(90), 3, 12) } },
  places: { note: "towns or streets they go to", looks: ["chips", "wall"], fields: { items: list(line(40), 2, 24) } },
  story: { note: "how the business came to be, in their own voice", looks: ["letter", "moments"], fields: { items: list({ when: line(30, false), text: line(420) }, 1, 5), by: line(60, false) } },
});
export const SECTION_TONES = Object.freeze(["calm", "bare", "strong"]);
export const SECTION_PAGES = Object.freeze(["home", "services", "about"]);
export const MAX_SECTIONS = 7;
const HOME_BLOCKS = Object.freeze({ trust: "trust-points", services: "services", about: "about", links: "creator-links", reviews: "reviews" });
export const SECTION_SPOTS = Object.freeze(["opening", ...Object.keys(HOME_BLOCKS)]);

const UNSAFE = /[<>]|(?:https?:\/\/|www\.|javascript:|data:|mailto:|tel:)/i;
// eslint-disable-next-line no-control-regex
const clean = (value, max) => { const text = (typeof value === "number" ? String(value) : typeof value === "string" ? value : "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim(); return UNSAFE.test(text) || text.length > max ? "" : text; };
function read(rule, value) {
  if (rule.type === "line") return clean(value, rule.max);
  if (rule.type === "list") { const out = (Array.isArray(value) ? value : []).slice(0, rule.max).map((item) => read(rule.item, item)).filter((item) => (typeof item === "string" ? item : item !== null)); return out.length >= rule.min ? out : null; }
  const out = {};
  for (const [key, part] of Object.entries(rule)) { const got = read(part, value?.[key]); if (part.type === "list" ? got === null : part.needed && !got) return null; if (got && got.length) out[key] = got; }
  return out;
}
// The last words of the home and the About page, above the button. Not a section of its own: they take the place of the template's "Ready to get started?".
const CLOSING = { text: line(180), button: line(24, false) };
// Anything from an AI or a saved plan is untrusted until it went through here.
export function normalizeSections(value) {
  const out = []; let closing = null;
  for (const raw of Array.isArray(value) ? value : []) {
    if (raw?.kind === "closing") { const words = read(CLOSING, raw); const heading = clean(raw.title, 80); if (words && heading) closing = { kind: "closing", title: heading, ...words }; continue; }
    if (out.length === MAX_SECTIONS) continue;
    const kind = Object.hasOwn(SECTION_KINDS, raw?.kind) ? SECTION_KINDS[raw.kind] : null; const title = clean(raw?.title, 80);
    const body = kind && (title || raw.kind === "words") ? read(kind.fields, raw) : null; // one strong sentence needs no heading
    if (!body) continue;
    out.push({
      kind: raw.kind, look: kind.looks.includes(raw.look) ? raw.look : kind.looks[0], tone: SECTION_TONES.includes(raw.tone) ? raw.tone : "calm",
      page: SECTION_PAGES.includes(raw.page) ? raw.page : "home", after: SECTION_SPOTS.includes(raw.after) ? raw.after : "services", ...(title ? { title } : {}), ...(clean(raw.intro, 220) ? { intro: clean(raw.intro, 220) } : {}), ...body,
    });
  }
  return closing ? [...out, closing] : out;
}

// ---- the page code ----
const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const tag = (name, text, extra = "") => (text ? `<${name}${extra}>${esc(text)}</${name}>` : "");
const each = (items, make) => items.map(make).join("");
const priced = (item) => `<li><span class="made-name">${esc(item.name)}</span>${item.price ? `<b>${esc(item.price)}</b>` : ""}${tag("small", item.note)}</li>`;
const letter = (name) => esc((name.match(/[\p{L}\p{N}]/u)?.[0] ?? "").toUpperCase());
const BODY = {
  prices: (s) => `<ul class="made-prices">${each(s.items, priced)}</ul>`,
  menu: (s) => `<div class="made-groups">${each(s.groups, (g) => `<div>${tag("h3", g.name)}<ul class="made-prices">${each(g.items, priced)}</ul></div>`)}</div>`,
  packages: (s) => `<div class="made-grid">${each(s.items, (p) => `<article class="made-card">${tag("h3", p.name)}${tag("b", p.price)}<ul class="made-ticks">${each(p.points, (t) => tag("li", t))}</ul></article>`)}</div>`,
  steps: (s) => `<ol class="made-steps">${each(s.items, (p) => `<li>${tag("h3", p.title)}${tag("p", p.text)}</li>`)}</ol>`,
  questions: (s) => (s.look === "fold" ? `<div class="made-folds">${each(s.items, (q) => `<details>${tag("summary", q.question)}${tag("p", q.answer)}</details>`)}</div>` : `<div class="made-asked">${each(s.items, (q) => `<div>${tag("h3", q.question)}${tag("p", q.answer)}</div>`)}</div>`),
  hours: (s) => `<dl class="made-hours">${each(s.items, (h) => `<div>${tag("dt", h.days)}${tag("dd", h.hours)}</div>`)}</dl>`,
  people: (s) => `<div class="made-grid">${each(s.items, (p) => `<article class="made-card"><span class="made-letter" aria-hidden="true">${letter(p.name)}</span>${tag("h3", p.name)}${tag("small", p.role)}${tag("p", p.text)}</article>`)}</div>`,
  words: (s) => `<blockquote class="made-words">${tag("p", s.text)}${tag("p", s.by, ' class="made-by"')}</blockquote>`,
  numbers: (s) => `<dl class="made-numbers">${each(s.items, (n) => `<div>${tag("dt", n.label)}${tag("dd", n.value)}</div>`)}</dl>`,
  included: (s) => `<ul class="made-ticks">${each(s.items, (t) => tag("li", t))}</ul>`,
  places: (s) => `<ul class="made-places">${each(s.items, (t) => tag("li", t))}</ul>`,
  story: (s) => `<div class="made-story">${each(s.items, (p) => `<div>${tag("small", p.when)}${tag("p", p.text)}</div>`)}${tag("p", s.by, ' class="made-by"')}</div>`,
};
export function sectionHtml(section, number) {
  const id = `made-${number}`;
  return `      <section class="section-shell made" id="${id}" data-kind="${section.kind}" data-look="${section.look}" data-tone="${section.tone}" ${section.title ? `aria-labelledby="${id}-title"` : 'aria-label="In one sentence"'}>\n${section.title ? `        <div class="made-head">${tag("h2", section.title, ` id="${id}-title"`)}${tag("p", section.intro)}</div>\n` : ""}        ${BODY[section.kind](section)}\n      </section>\n`;
}
const STYLE_ANCHOR = '    <link rel="stylesheet" href="./a11y.css" />\n';
const CTA = '      <section class="section-shell cta-band">\n';
// Writes the sections into a saved page. Every place has to be there exactly once; if the page is not what we expect it comes back untouched.
export function applySections(html, pageId, value) {
  const all = normalizeSections(value); const closing = all.find((s) => s.kind === "closing") ?? null;
  const sections = all.filter((s) => s.kind !== "closing").map((section, i) => ({ section, number: i + 1 })).filter(({ section }) => section.page === pageId);
  if ((!sections.length && !closing) || typeof html !== "string" || html.split(STYLE_ANCHOR).length !== 2) return html;
  let out = html;
  if (closing?.button) out = out.replace(/(<a class="primary-button" id="band-cta"[^>]*>)[^<]*(<\/a>)/, (_all, start, end) => `${start}${esc(closing.button)}${end}`);
  if (closing && pageId !== "services") { // the Services page keeps its own question there ("Need something that is not listed?")
    const band = /( {6}<section class="section-shell cta-band">\n {8}<div>\n)[\s\S]*?(\n {8}<\/div>\n)/g;
    if (out.match(band)?.length !== 1) return html;
    out = out.replace(band, (_all, start, end) => `${start}          ${tag("h2", closing.title)}\n          ${tag("p", closing.text)}${end}`);
  }
  if (!sections.length) return out;
  if (pageId === "home") {
    for (const spot of SECTION_SPOTS) {
      const mine = sections.filter(({ section }) => section.after === spot).map(({ section, number }) => sectionHtml(section, number)).join("");
      if (!mine) continue;
      const place = spot === "opening" ? /^ {6}<section class="hero section-shell">[\s\S]*?\n {6}<\/section>\n/gm : new RegExp(`^ {6}<section [^>]*\\bid="${HOME_BLOCKS[spot]}"[^>]*>(?:</section>|[\\s\\S]*?\\n {6}</section>)\\n`, "gm");
      if (out.match(place)?.length !== 1) return html;
      out = out.replace(place, (block) => block + mine);
    }
  } else {
    if (out.split(CTA).length !== 2) return html;
    out = out.replace(CTA, () => sections.map(({ section, number }) => sectionHtml(section, number)).join("") + CTA);
  }
  return out.replace(STYLE_ANCHOR, `    <link rel="stylesheet" href="./sections.css" />\n${STYLE_ANCHOR}`);
}
export function applySectionsToBase64(base64, pageId, value) {
  const text = new TextDecoder().decode(Uint8Array.from(atob(String(base64).replace(/\s/g, "")), (c) => c.charCodeAt(0)));
  const changed = applySections(text, pageId, value);
  if (changed === text) return base64;
  const bytes = new TextEncoder().encode(changed); let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
export const sectionFilesFor = (value) => (normalizeSections(value).some((s) => s.kind !== "closing") ? ["sections.css"] : []);
