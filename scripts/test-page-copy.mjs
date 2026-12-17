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


// ---- planner side: which businesses get which wording (no AI, deterministic)
const modSource = fs.readFileSync("supabase/functions/_shared/page-copy.mjs", "utf8");
const loadMod = (source) => import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
const mod = await loadMod(modSource);
const planRules = (m, plannerSrc = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8"), builderSrc = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8"), templateSrc = app) => ({
  creatorsGetCreatorWording: ["YouTube creator", "Podcast", "Twitch streamer", "Content creator", "music Musician", "Influencer and vlogger", "TikTok creator"].every((t) => JSON.stringify(m.pageCopyFor({ businessType: t })) === JSON.stringify(m.CREATOR_PAGE_COPY)) && JSON.stringify(m.pageCopyFor({ businessType: "Studio", industry: "Podcasting" })) === JSON.stringify(m.CREATOR_PAGE_COPY),
  everyoneElseGetsNothing: ["Tree service", "Plumbing and heating", "Cleaning service", "Hair salon", "Cafe and bakery", "Roofing and repairs", "Dental clinic", "Content marketing agency", "Creative agency", "Law firm", "YouTube SEO consultant", "Video streaming installer", ""].every((t) => Object.keys(m.pageCopyFor({ businessType: t })).length === 0) && Object.keys(m.pageCopyFor()).length === 0 && Object.keys(m.pageCopyFor({ businessType: null, industry: 5 })).length === 0,
  keysMatchTemplate: (() => { const fn = (templateSrc.match(/function applyPageCopy\(copy, pageId\) \{[\s\S]*?\n\}\n/) || [""])[0]; const used = [...new Set([...fn.matchAll(/copy\.([A-Za-z]+)/g)].map((x) => x[1]))].sort(); return used.length > 0 && used.join() === [...m.PAGE_COPY_KEYS].sort().join(); })(),
  wordingFitsCaps: Object.entries(m.CREATOR_PAGE_COPY).every(([k, v]) => v.length <= (k.endsWith("Intro") ? 200 : 80) && !/[<>]|https?:/i.test(v)) && Object.keys(m.CREATOR_PAGE_COPY).join() === m.PAGE_COPY_KEYS.join(),
  normalizeIsStrict: JSON.stringify(m.normalizePageCopy({ servicesHeading: " Hi  there ", evil: "x", contactHeading: "<script>alert(1)</script>", aboutHeading: "see https://x.com", servicesIntro: 5, homeServicesHeading: "" })) === JSON.stringify({ servicesHeading: "Hi there" }) && [null, "x", 5, [], [{ servicesHeading: "a" }]].every((v) => Object.keys(m.normalizePageCopy(v)).length === 0) && m.normalizePageCopy({ servicesHeading: "x".repeat(300) }).servicesHeading.length === 80 && m.normalizePageCopy({ servicesIntro: "x".repeat(500) }).servicesIntro.length === 200,
  nothingAddedWhenEmpty: JSON.stringify(m.pageCopyConfigExtra({})) === "{}" && JSON.stringify(m.pageCopyConfigExtra(null)) === "{}" && m.pageCopyConfigExtra(m.CREATOR_PAGE_COPY).pageCopy.contactHeading === "Say hello",
  plannerAndBuilderWired: /page_copy: pageCopyFor\(\{ businessType, industry: setupField\(setupFields, "Industry"\) \}\)/.test(plannerSrc) && /\.\.\.pageCopyConfigExtra\(buildPlan\.page_copy\)/.test(builderSrc),
});
const pr = planRules(mod);
for (const [name, ok] of Object.entries({
  "creator-type businesses (video, podcast, streaming, music, social) get creator wording": pr.creatorsGetCreatorWording,
  "every other business, and unclear input, gets no wording at all (default words stay)": pr.everyoneElseGetsNothing,
  "the plan's wording keys are exactly the keys the template reads (no drift)": pr.keysMatchTemplate,
  "the creator wording fits the template's length caps and holds no markup or addresses": pr.wordingFitsCaps,
  "stored wording is untrusted: only named keys, plain text, capped, no markup or addresses": pr.normalizeIsStrict,
  "no wording means nothing is added to the site config": pr.nothingAddedWhenEmpty,
  "the planner puts the wording into the plan and the builder writes it into the site config": pr.plannerAndBuilderWired,
})) check(name, ok);
const ctlPlan = async (label, rule, mutate) => { const m = await loadMod(mutate(modSource)); check(`control: ${label}`, !planRules(m)[rule]); };
await ctlPlan("local businesses get creator wording too", "everyoneElseGetsNothing", (t) => t.replace("return CREATOR.test(text) ?", "return true ?"));
await ctlPlan("creators get nothing", "creatorsGetCreatorWording", (t) => t.replace("return CREATOR.test(text) ?", "return false ?"));
await ctlPlan("a marketing agency is mistaken for a creator", "everyoneElseGetsNothing", (t) => t.replace("content creators?|creators?", "content|creators?"));
await ctlPlan("a key is added that the template never reads", "keysMatchTemplate", (t) => t.replace('"contactIntro"];', '"contactIntro", "extraKey"];'));
await ctlPlan("the intro length cap is gone", "normalizeIsStrict", (t) => t.replace("const text = clean(value[key], limit);", "const text = clean(value[key], 5000);"));
await ctlPlan("markup is allowed in the wording", "normalizeIsStrict", (t) => t.replace("if (text && !UNSAFE.test(text)) out[key] = text;", "if (text) out[key] = text;"));
await ctlPlan("unknown keys are kept", "normalizeIsStrict", (t) => t.replace("for (const key of PAGE_COPY_KEYS) {", "for (const key of Object.keys(value)) {"));
await ctlPlan("an empty block still writes a pageCopy entry", "nothingAddedWhenEmpty", (t) => t.replace("return Object.keys(copy).length ? { pageCopy: copy } : {};", "return { pageCopy: copy };"));
{ const planner = fs.readFileSync("supabase/functions/prepare-build-plan/index.ts", "utf8"); const builder = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
  check("control: the planner stops adding the wording", !planRules(mod, planner.replace("page_copy: pageCopyFor(", "page_copy_off: pageCopyFor(")).plannerAndBuilderWired);
  check("control: the builder stops writing the wording", !planRules(mod, planner, builder.replace("...pageCopyConfigExtra(buildPlan.page_copy),", "")).plannerAndBuilderWired); }


// ---- saved-page side (the builder writes the wording into each page so there is no flash of default words)
{
  const builder = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
  const mod = await import("../supabase/functions/_shared/page-copy.mjs");
  const { applyPageCopyToHtml, applyPageCopyToBase64, PAGE_COPY_SLOTS, CREATOR_PAGE_COPY } = mod;
  const b64 = (t) => Buffer.from(t, "utf8").toString("base64");
  const unb64 = (t) => Buffer.from(t, "base64").toString("utf8");
  const pages = { home, services, contact, about: fs.readFileSync("templates/business-v2/about.html", "utf8") };
  const anchorsOk = Object.entries(PAGE_COPY_SLOTS).every(([id, slots]) => slots.every(([el]) => pages[id].split(`id="${el}"`).length === 2));
  check("every wording slot exists exactly once on its real template page", anchorsOk);
  check("slots match the template's applyPageCopy mapping", Object.entries(PAGE_COPY_SLOTS).every(([id, slots]) => slots.every(([el, key]) => new RegExp(`pageId === '${id}'[^\\n]*put\\('${el}', copy\\.${key},`).test(app))));
  const r = Object.fromEntries(Object.keys(pages).map((id) => [id, applyPageCopyToHtml(pages[id], id, CREATOR_PAGE_COPY)]));
  check("creator wording lands in every saved page, nothing skipped", Object.values(r).every((x) => x.skipped.length === 0) && r.services.html.includes(">What we make</h1>") && r.contact.html.includes(">Say hello</h1>") && r.about.html.includes(">Who we are</h1>") && r.home.html.includes(">What we make</h2>"));
  check("no wording means the very same page back", applyPageCopyToHtml(services, "services", {}).html === services && applyPageToBase64Same());
  function applyPageToBase64Same() { const t = b64(services); return applyPageCopyToBase64(t, "services", {}).base64 === t; }
  check("text is escaped and unsafe wording is refused", applyPageCopyToHtml(services, "services", { servicesHeading: "Tom & Jerry's \"best\"" }).html.includes("Tom &amp; Jerry&#39;s &quot;best&quot;") && applyPageCopyToHtml(services, "services", { servicesHeading: "<script>x</script>" }).html === services);
  check("a missing or duplicated anchor is skipped and reported, never guessed", applyPageCopyToHtml("<p>x</p>", "services", CREATOR_PAGE_COPY).skipped.join() === "page-heading,page-intro" && applyPageCopyToHtml(services + services, "services", CREATOR_PAGE_COPY).applied.length === 0);
  check("the base64 form round-trips UTF-8", unb64(applyPageCopyToBase64(b64(services), "services", { servicesHeading: "Café ☕ créateurs" }).base64).includes(">Café ☕ créateurs</h1>"));
  check("the builder calls it for every multi-page page", /applyPageCopyToBase64\(page\.base64, pageId, buildPlanRecord\.page_copy\)/.test(builder));
  check("control: a builder that stops calling it is caught", !/applyPageCopyToBase64\(page\.base64, pageId, buildPlanRecord\.page_copy\)/.test(builder.replace("applyPageCopyToBase64(page.base64", "x(page.base64")));
}
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll page-copy checks passed.");
