// Offline test (2026-12-07): the "signature" style of templates/business-v2 (centred hero, serif headline, italic accent phrase, pill label and buttons).
// The accent-phrase rule is real code, so it is run here against sample headlines; the CSS and script wiring are checked as text. Controls break each rule.
import fs from "node:fs";

let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const app = fs.readFileSync("templates/business-v2/app.js", "utf8");
const css = fs.readFileSync("templates/business-v2/styles.css", "utf8");

const fnSource = (text) => { const m = /function accentSplit\(headline\) \{[\s\S]*?\n\}\n/.exec(text); return m ? m[0] : null; };
const loadSplit = (text) => { const src = fnSource(text); if (!src) return null; return new Function(`${src}; return accentSplit;`)(); };
const split = loadSplit(app);

const rules = {
  "the accent rule exists and can be loaded": () => typeof split === "function",
  "two sentences: the last sentence is the accent": (f = split) => { const r = f("We fix roofs. Fast and fair."); return !!r && r.lead === "We fix roofs." && r.tail === "Fast and fair."; },
  "one long sentence: its last words are the accent": (f = split) => { const r = f("Your website should work as hard as your business."); return !!r && r.tail === "as hard as your business." && r.lead === "Your website should work"; },
  "a short headline gets no accent (nothing is forced)": (f = split) => f("Roofs that last.") === null && f("") === null && f(undefined) === null,
  "the accent never swallows the whole headline": (f = split) => { for (const h of ["a b c d e f", "one two three four five six seven eight nine ten", "Hello there. Yes."]) { const r = f(h); if (r && (!r.lead || !r.tail)) return false; } return true; },
  "the style switch only accepts modern or signature and falls back to modern": (a = app) => /const STYLE_KEYS = \['modern', 'signature'\];/.test(a) && /dataset\.style = STYLE_KEYS\.includes\(design\?\.styleKey\) \? design\.styleKey : 'modern'/.test(a),
  "the headline is built from text nodes only (no HTML is parsed from the config)": (a = app) => { const m = /function renderHeadline\(headline\) \{[\s\S]*?\n\}\n/.exec(a); return !!m && !/innerHTML|insertAdjacentHTML|outerHTML/.test(m[0]) && /textContent = parts\.tail/.test(m[0]); },
  "the modern style keeps a plain-text headline": (a = app) => /if \(document\.documentElement\.dataset\.style !== 'signature'\) return;/.test(a),
  "the signature style turns the big-panel logo choice into the centred one": (a = app) => /: style !== 'signature';\n  if \(\(spot === 'header_panel' \|\| spot === 'opening_left'\) && !hasPanel\) spot = 'centered'/.test(a),
  "every signature rule is scoped to data-style=signature (modern is untouched)": (c = css) => { const block = c.slice(c.indexOf("Signature style")); const lines = block.split("\n").filter((l) => /\{/.test(l) && !/^\s*@media|^\/\*/.test(l.trim())); return lines.length > 8 && lines.every((l) => /data-style="signature"/.test(l)); },
  "the signature hero is one centred column with the decorative cards hidden": (c = css) => /\[data-style="signature"\] \.hero \{[^}]*grid-template-columns: 1fr[^}]*text-align: center/.test(c) && /\[data-style="signature"\] \.hero-visual \{ display: none; \}/.test(c),
  "the italic accent uses the look's own accent colour": (c = css) => /\[data-style="signature"\] \.hero h1 em \{[^}]*font-style: italic[^}]*color: var\(--accent\)/.test(c),
  "headlines use system serif fonts only (no web font to load)": (c = css) => /--display: "Iowan Old Style", "Palatino Linotype", Palatino/.test(c) && !/@import|@font-face|fonts\.googleapis/.test(c),
  "the phone layout shrinks the headline and drops the minimum height": (c = css) => /@media \(max-width: 760px\) \{\s*:root\[data-style="signature"\] \.hero \{ min-height: 0;/.test(c),
  "the signature style also restyles the sections below the hero (headings, service cards, about, call-to-action, footer)": (c = css) => ["section-heading h2", "section-heading {", "service-card {", "service-card h3", "about-section {", "cta-band {", "footer {"].every((sel) => c.includes(`:root[data-style="signature"] .${sel}`) || c.includes(`:root[data-style="signature"] ${sel}`)),
  "signature serif headings do not inherit the tight sans-serif letter spacing": (c = css) => /\[data-style="signature"\] \.section-heading h2[^{]*\{[^}]*letter-spacing:\s*-\.012em/.test(c),
};
for (const [name, rule] of Object.entries(rules)) check(name, rule());

const ctl = (label, rule, ...args) => check(`control: ${label}`, !rules[rule](...args));
const mutatedSplit = (from, to) => loadSplit(app.replace(from, to));
ctl("the last sentence is no longer picked", "two sentences: the last sentence is the accent", mutatedSplit("sentences[1], tail: sentences[2]", "sentences[2], tail: sentences[1]"));
ctl("one-sentence headlines lose their accent", "one long sentence: its last words are the accent", mutatedSplit("Math.round(words.length * 0.5)", "0"));
ctl("short headlines get forced accents", "a short headline gets no accent (nothing is forced)", mutatedSplit("if (words.length < 6) return null;", ""));
ctl("the whole headline can be swallowed", "the accent never swallows the whole headline", mutatedSplit("Math.min(5, Math.max(2,", "Math.min(50, Math.max(20,"));
ctl("any style value is accepted", "the style switch only accepts modern or signature and falls back to modern", app.replace("dataset.style = STYLE_KEYS.includes(design?.styleKey) ? design.styleKey : 'modern'", "dataset.style = design?.styleKey"));
ctl("HTML gets parsed into the headline", "the headline is built from text nodes only (no HTML is parsed from the config)", app.replace("el.textContent = '';", "el.innerHTML = headline;"));
ctl("the modern style also gets the accent", "the modern style keeps a plain-text headline", app.replace("if (document.documentElement.dataset.style !== 'signature') return;", ""));
ctl("a signature rule leaks into the modern style", "every signature rule is scoped to data-style=signature (modern is untouched)", css.replace(':root[data-style="signature"] .eyebrow { display: inline-flex;', ".eyebrow { display: inline-flex;"));
ctl("the accent loses the gold", "the italic accent uses the look's own accent colour", css.replace("font-weight: 400; color: var(--accent); }", "font-weight: 400; }"));
ctl("a web font sneaks in", "headlines use system serif fonts only (no web font to load)", css + "\n@import url(https://fonts.googleapis.com/css2?family=Playfair);");
ctl("the phone rule is removed", "the phone layout shrinks the headline and drops the minimum height", css.replace(':root[data-style="signature"] .hero { min-height: 0;', ':root[data-style="signature"] .hero { min-height: 700px;'));

ctl("the section headings squash again", "signature serif headings do not inherit the tight sans-serif letter spacing", css.replace("letter-spacing: -.012em; line-height: 1.12;", ""));
ctl("the service cards stay in the modern look", "the signature style also restyles the sections below the hero (headings, service cards, about, call-to-action, footer)", css.replace(':root[data-style="signature"] .service-card {', ".service-cardX {"));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll signature-style checks passed.");
