// Guard for docs/prototypes/story-scroll/index.html (2026-12-09): the experiment must stay self-contained and safe to open. PROTO_FILE lets a control point at a broken copy.
import fs from "node:fs";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const html = fs.readFileSync(process.env.PROTO_FILE || "docs/prototypes/story-scroll/index.html", "utf8");
check("no outside files or addresses (no src/href/url pointing out, no fetch, no libraries)", !/(src|href)\s*=\s*["']?(https?:)?\/\//i.test(html) && !/url\(\s*["']?(https?:)?\/\//i.test(html) && !/\b(fetch|XMLHttpRequest|WebSocket|import\s*\(|eval|new Function|document\.write|innerHTML)\b/.test(html));
check("a visitor who asks for less motion, or has no canvas, gets plain stacked text", /prefers-reduced-motion: reduce/.test(html) && /if \(reduce \|\| !ctx\) return;/.test(html) && /html:not\(\[data-story="on"\]\) \.track \{ height: auto; \}/.test(html));
check("scrolling is passive and drawing happens once per animation frame", /addEventListener\('scroll', onScroll, \{ passive: true \}\)/.test(html) && /requestAnimationFrame\(update\)/.test(html) && /if \(!ticking\)/.test(html));
check("it never draws more than twice the pixels", /Math\.min\(window\.devicePixelRatio \|\| 1, 2\)/.test(html));
check("the picture is decorative (hidden from screen readers) and the words are real text on the page", /<canvas id="canvas" aria-hidden="true">/.test(html) && /<h2>It starts small<\/h2>/.test(html));
check("it is not indexed by search engines", /name="robots" content="noindex"/.test(html));
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll story scroll prototype checks passed.");
