// Offline test for per-site heading wording (owner request 2026-12-08: creator sites should not say "What we help customers with"). The template's applyPageCopy()
// reads an optional siteConfig.pageCopy block. The REAL function runs here against a tiny fake page; planted-bug controls prove each rule can fail.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const app = fs.readFileSync("templates/business-v2/app.js", "utf8");
const home = fs.readFileSync("templates/business-v2/index.html", "utf8");
const services = fs.readFileSync("templates/business-v2/services.html", "utf8");
const contact = fs.readFileSync("templates/business-v2/contact.html", "utf8");
const example = fs.readFileSync("templates/business-v2/demos/fern-and-field-studio.config.js", "utf8");

function build(source) {
  const fn = (source.match(/function applyPageCopy\(copy, pageId\) \{[\s\S]*?\n\}\n/) || [""])[0];
  if (!fn) return null;
  return (copy, pageId, ids = ["services-teaser-heading", "services-teaser-intro", "page-heading", "page-intro"]) => {
    const nodes = Object.fromEntries(ids.map((id) => [id, { textContent: `default:${id}` }]));
    const text = (id, value) => { const n = nodes[id]; if (n) n.textContent = value || ""; };
    new Function("text", `${fn}; applyPageCopy(${JSON.stringify(copy ?? null)}, ${JSON.stringify(pageId)});`)(text);
    return Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, v.textContent]));
  };
}
const rules = {
  "the home teaser, the Services page and the Contact page take their own wording": (src = app) => { const run = build(src); if (!run) return false; const c = { homeServicesHeading: "H1", homeServicesIntro: "I1", servicesHeading: "H2", servicesIntro: "I2", contactHeading: "H3", contactIntro: "I3", aboutHeading: "H4" };
    const h = run(c, "home"), s = run(c, "services"), k = run(c, "contact"), ab = run(c, "about");
    return h["services-teaser-heading"] === "H1" && h["services-teaser-intro"] === "I1" && s["page-heading"] === "H2" && s["page-intro"] === "I2" && k["page-heading"] === "H3" && k["page-intro"] === "I3" && ab["page-heading"] === "H4"; },
  "each page only changes its own headings": (src = app) => { const run = build(src); if (!run) return false; const c = { homeServicesHeading: "H1", servicesHeading: "H2", contactHeading: "H3" };
    const h = run(c, "home"), s = run(c, "services"), a = run(c, "about");
    return h["page-heading"] === "default:page-heading" && s["services-teaser-heading"] === "default:services-teaser-heading" && a["page-heading"] === "default:page-heading" && a["services-teaser-heading"] === "default:services-teaser-heading"; },
  "missing, empty, blank or non-text wording keeps the default words": (src = app) => { const run = build(src); if (!run) return false;
    return [undefined, null, 5, "x", [], {}, { servicesHeading: "" }, { servicesHeading: "   " }, { servicesHeading: 5 }, { servicesHeading: { a: 1 } }, { servicesHeading: ["a"] }].every((c) => run(c, "services")["page-heading"] === "default:page-heading"); },
  "wording is trimmed, tidied and length-capped (80 for headings, 200 for intros)": (src = app) => { const run = build(src); if (!run) return false;
    const s = run({ servicesHeading: `  Hello \n   there ${"x".repeat(200)}`, servicesIntro: "y".repeat(500) }, "services");
    return s["page-heading"].startsWith("Hello there x") && s["page-heading"].length === 80 && s["page-intro"].length === 200; },
  "wording is set as plain text only (no markup is ever parsed)": (src = app) => { const fn = (src.match(/function applyPageCopy\(copy, pageId\) \{[\s\S]*?\n\}\n/) || [""])[0]; return Boolean(fn) && !/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(fn) && /text\(id, t\)/.test(fn); },
  "a page with a missing heading element does not break": (src = app) => { const run = build(src); if (!run) return false; try { run({ servicesHeading: "x" }, "services", []); return true; } catch { return false; } },
  "the template really calls it on every page with the config's block": (src = app) => /applyPageCopy\(siteConfig\.pageCopy, pageId\);/.test(src),
};
for (const [name, rule] of Object.entries(rules)) check(name, rule());
check("the home page and the two inner pages ship the default words and the elements the wording is written into", /id="services-teaser-heading">What we help customers with</.test(home) && /id="services-teaser-intro">A few of the ways we can help/.test(home) && /id="page-heading">What we help customers with</.test(services) && /id="page-intro">Choose the service you need/.test(services) && /id="page-heading">Get in touch</.test(contact) && /id="page-intro">Use the contact options below/.test(contact));
check("the creator example uses its own wording on every page that has default words", ["homeServicesHeading", "homeServicesIntro", "servicesHeading", "servicesIntro", "aboutHeading", "contactHeading", "contactIntro"].every((k) => new RegExp(`${k}: "[^"]{3,}"`).test(example)));

const ctl = (label, rule, source) => check(`control: ${label}`, !rules[rule](source));
ctl("the Services page ignores its wording", "the home teaser, the Services page and the Contact page take their own wording", app.replace("put('page-heading', copy.servicesHeading, 80);", ""));
ctl("the About page ignores its wording", "the home teaser, the Services page and the Contact page take their own wording", app.replace("put('page-heading', copy.aboutHeading, 80);", ""));
ctl("every page changes every heading", "each page only changes its own headings", app.replace("if (pageId === 'services') {", "if (true) {"));
ctl("blank wording replaces the default with nothing", "missing, empty, blank or non-text wording keeps the default words", app.replace("if (t) text(id, t);", "text(id, t);"));
ctl("numbers are accepted as wording", "missing, empty, blank or non-text wording keeps the default words", app.replace("typeof value === 'string' ? value.replace", "value !== undefined ? String(value).replace"));
ctl("the length cap is gone", "wording is trimmed, tidied and length-capped (80 for headings, 200 for intros)", app.replace(".slice(0, max) : '');", " : '');"));
ctl("wording is written as HTML", "wording is set as plain text only (no markup is ever parsed)", app.replace("if (t) text(id, t);", "if (t) { const n = $(id); if (n) n.innerHTML = t; }"));
ctl("a missing heading element throws", "a page with a missing heading element does not break", app.replace("const put = (id, value, max) => {", "const put = (id, value, max) => { $(id).id;"));
ctl("the template never calls it", "the template really calls it on every page with the config's block", app.replace("  applyPageCopy(siteConfig.pageCopy, pageId);\n", ""));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll page-copy checks passed.");
