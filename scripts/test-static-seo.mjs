// Offline test: the real title, description, share tags and headline written into the SAVED page (supabase/functions/_shared/static-seo.mjs), audit finding F3, 2026-12-03.
// Runs against the REAL template: every placeholder must exist exactly once (so a template edit cannot silently turn this off), no placeholder may survive, hostile values are escaped,
// the structured data can never close its own tag, SEO-off pages get no share tags, and the parked builder patch applies alone and together with the brand patch.
// The page in a real browser, with and without scripts, is proven by scripts/manual/static-seo-e2e.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ANCHORS, applyStaticSeo, applyStaticSeoToBase64, staticSeoFacts } from "../supabase/functions/_shared/static-seo.mjs";
import { applyStaticOptionsToBase64 } from "../supabase/functions/_shared/site-options.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const template = fs.readFileSync("templates/business-v1/index.html", "utf8");
const app = fs.readFileSync("templates/business-v1/app.js", "utf8");
const facts = (extra = {}) => ({
  seoEnabled: true, title: "Oak Ridge Tree Service | Chico", description: "Tree removal, pruning and stump grinding in Chico, California.", businessName: "Oak Ridge Tree Service",
  phone: "(555) 010-2000", email: "hello@example.com", serviceArea: "Chico, California", eyebrow: "Tree care in Chico", headline: "Tree work, done carefully.", subheadline: "Removal, pruning and stump grinding in Chico, California.",
  services: [{ title: "Tree removal", description: "Removal of trees that need to come down, with the area left tidy once the work is finished and the debris is cleared away for good." }, { title: "Pruning", description: "Trimming and shaping trees." }], ...extra,
});
const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
const unb64 = (text) => Buffer.from(text, "base64").toString("utf8");

// ---- the template still has every placeholder exactly once (drift guard) ----
check("every placeholder in the real template exists exactly once, so nothing is silently skipped", Object.entries(ANCHORS).every(([, anchor]) => template.split(anchor).length === 2), Object.entries(ANCHORS).filter(([, a]) => template.split(a).length !== 2).map(([k]) => k).join(","));

// ---- the real page text lands in the saved page ----
const done = applyStaticSeo(template, facts());
check("all nine parts are applied to the real template and none is skipped", done.applied.length === 9 && done.skipped.length === 0, JSON.stringify(done.skipped));
check("the two hero cards show the business's own first two services, shortened like the template's script does", /id="hero-card-main"><span>01<\/span><strong>Tree removal<\/strong><small>Removal of trees that need to come down, with the area left tidy once the work is\u2026<\/small>/.test(done.html) && /id="hero-card-alt"><span>02<\/span><strong>Pruning<\/strong><small>Trimming and shaping trees\.<\/small>/.test(done.html));
check("the saved page has the real title, description, name, eyebrow, headline and sub-headline", /<title>Oak Ridge Tree Service \| Chico<\/title>/.test(done.html) && /<meta name="description" content="Tree removal, pruning and stump grinding in Chico, California\." \/>/.test(done.html)
  && /<span id="brand-name">Oak Ridge Tree Service<\/span>/.test(done.html) && /<strong id="footer-name">Oak Ridge Tree Service<\/strong>/.test(done.html) && /id="hero-eyebrow">Tree care in Chico</.test(done.html) && /<h1 id="hero-headline">Tree work, done carefully\.<\/h1>/.test(done.html) && /id="hero-subheadline">Removal, pruning/.test(done.html));
check("NO placeholder survives in the saved page", ["Terium-Business Site", "Your Business", "Clear services", "Simple next steps", "Plain, modern, easy-to-scan", "Local business website managed by Terium Web", "A local business website managed by Terium Web", "approved Terium Web intake"].every((p) => !done.html.includes(p)));
check("share tags are written: type, title, description and site name, once each", ["og:type", "og:title", "og:description", "og:site_name"].every((tag) => (done.html.match(new RegExp(`property="${tag}"`, "g")) || []).length === 1) && /property="og:title" content="Oak Ridge Tree Service \| Chico"/.test(done.html));
check("the business structured data is written as valid JSON with only the client's own facts", (() => {
  const match = /<script type="application\/ld\+json" id="nxq-ld">([\s\S]*?)<\/script>/.exec(done.html); if (!match) return false;
  const data = JSON.parse(match[1]);
  return data["@type"] === "LocalBusiness" && data.name === "Oak Ridge Tree Service" && data.telephone === "(555) 010-2000" && data.email === "hello@example.com" && data.areaServed === "Chico, California" && Object.keys(data).sort().join() === "@context,@type,areaServed,description,email,name,telephone";
})());
check("the rest of the page is untouched (everything outside the nine parts is byte for byte the same)", (() => { const stripped = (text) => text.replace(/<title>[^<]*<\/title>/, "").replace(/<meta name="description"[^>]*\/>(\s*<meta property[^>]*\/>)*(\s*<script type="application\/ld\+json"[\s\S]*?<\/script>)?/, "").replace(/<span id="brand-name">[^<]*<\/span>/, "").replace(/<strong id="footer-name">[^<]*<\/strong>/, "").replace(/<p class="eyebrow" id="hero-eyebrow">[^<]*<\/p>/, "").replace(/<h1 id="hero-headline">[\s\S]*?<\/h1>/, "").replace(/<p class="hero-subheadline"[^>]*>[^<]*<\/p>/, "").replace(/<div class="visual-card visual-card-main"[^>]*>[\s\S]*?<\/div>/, "").replace(/<div class="visual-card visual-card-alt"[^>]*>[\s\S]*?<\/div>/, ""); return stripped(done.html) === stripped(template); })());

// ---- hostile values ----
const hostile = applyStaticSeo(template, facts({ title: '</title><script>alert(1)</script>', description: 'He said "hi" & <b>left</b> \'now\'', businessName: '"><img src=x onerror=alert(1)>', headline: "</h1><script>x</script>", eyebrow: "a\u0000b\u0007c\nd", subheadline: "x".repeat(5000), phone: "1</script><script>alert(1)", email: "a@b.c ", serviceArea: "<>" }));
check("hostile text is escaped everywhere: no script or image tag can come out of a value", !/<script>alert|<img src=x|<script>x/.test(hostile.html.replace(/<script type="application\/ld\+json"[\s\S]*?<\/script>/, "")) && (hostile.html.match(/<script/g) || []).length === (template.match(/<script/g) || []).length + 1);
check("the structured data can never close its own tag, even with '</script>' in a value, and is still valid JSON", (() => { const m = /id="nxq-ld">([\s\S]*?)<\/script>/.exec(hostile.html); return Boolean(m) && !m[1].includes("</") && JSON.parse(m[1]).telephone.includes("</script>"); })());
check("control characters become spaces and line separators are escaped; long text is cut to size", !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(hostile.html) && !hostile.html.includes(" ") && /id="hero-eyebrow">a b c d</.test(hostile.html) && !/x{301}/.test(hostile.html) && /x{300}</.test(hostile.html));
check("title is cut at 70 and description at 160 characters", (() => { const r = applyStaticSeo(template, facts({ title: "T".repeat(300), description: "D".repeat(400) })); return /<title>T{70}<\/title>/.test(r.html) && /content="D{160}" \/>/.test(r.html) && !/T{71}/.test(r.html) && !/D{161}/.test(r.html); })());
check("a quote or ampersand in the business name is escaped in attributes and text, so the page stays valid", (() => { const r = applyStaticSeo(template, facts({ businessName: 'Smith & Sons "Roofing"' })); return r.html.includes('content="Smith &amp; Sons &quot;Roofing&quot;"') && r.html.includes("<span id=\"brand-name\">Smith &amp; Sons &quot;Roofing&quot;</span>"); })());

// ---- the hero cards when the business has one service, or none ----
check("with ONE service the first card shows it and the second card is hidden, with no filler left behind", (() => { const r = applyStaticSeo(template, facts({ services: [{ title: "Only service", description: "The only one." }] })); return /id="hero-card-main"><span>01<\/span><strong>Only service<\/strong>/.test(r.html) && /id="hero-card-alt" hidden>/.test(r.html) && !r.html.includes("Simple next steps") && !r.html.includes("Easy paths from interest to contact"); })());
check("with NO services the cards are skipped and reported (left for the browser), never filled with nothing", (() => { const r = applyStaticSeo(template, facts({ services: [] })); return r.skipped.filter((s) => /^card/.test(s.part)).length === 2 && r.html.includes("Clear services"); })());

// ---- SEO off, and parts that cannot be applied ----
const off = applyStaticSeo(template, facts({ seoEnabled: false }));
check("with SEO switched off the page gets its real text but NO share tags and NO structured data", off.applied.length === 9 && !/og:|ld\+json/.test(off.html) && /<title>Oak Ridge/.test(off.html));
check("missing facts skip only their own part and say why; the placeholder is left for the browser to fill", (() => { const r = applyStaticSeo(template, { seoEnabled: true, title: "Only a title" }); return r.applied.join() === "title" && r.skipped.length === 8 && r.skipped.every((s) => s.reason === "no value") && r.html.includes("Your Business") && /<title>Only a title<\/title>/.test(r.html); })());
check("a placeholder that is missing or appears twice is skipped and reported, never guessed at", (() => {
  const missing = applyStaticSeo(template.replace(ANCHORS.title, "<title>Changed</title>"), facts()); const twice = applyStaticSeo(template + ANCHORS.headline, facts());
  return missing.skipped.some((s) => s.part === "title" && /exactly once/.test(s.reason)) && missing.applied.length === 8 && twice.skipped.some((s) => s.part === "headline") && twice.applied.length === 8;
})());
check("applying twice does nothing the second time (the placeholders are gone), so a retry cannot double anything", (() => { const again = applyStaticSeo(done.html, facts()); return again.html === done.html && again.applied.length === 0 && again.skipped.length === 9; })());
check("odd input never throws", [null, undefined, 5, {}, []].every((v) => { const r = applyStaticSeo(template, v); return typeof r.html === "string"; }) && applyStaticSeo(null, facts()).applied.length === 0 && applyStaticSeo(undefined, undefined).skipped.length === 1);

// ---- the builder works in base64 ----
check("base64 in, base64 out: the page text survives accents, emoji and other scripts byte for byte", (() => { const r = applyStaticSeoToBase64(b64(template), facts({ businessName: "Café Müller 🌳 北京", headline: "Ça va, Zoë?" })); const text = unb64(r.base64); return text.includes("Café Müller 🌳 北京") && text.includes("Ça va, Zoë?") && r.seo.applied.length === 9; })());
check("when nothing changes the SAME base64 comes back", (() => { const r = applyStaticSeoToBase64(b64("<html><body>no placeholders</body></html>"), facts()); return r.base64 === b64("<html><body>no placeholders</body></html>") && r.seo.applied.length === 0; })());
check("it runs after the existing options: 'hide from search' and 'light mode' are kept and the real text is added", (() => {
  const options = applyStaticOptionsToBase64(b64(template), { seo: false, color_mode: "light" }); const r = applyStaticSeoToBase64(options, facts({ seoEnabled: false })); const text = unb64(r.base64);
  return /name="robots" content="noindex, nofollow"/.test(text) && /data-mode="light"/.test(text) && /<title>Oak Ridge/.test(text) && !/og:/.test(text);
})());

// ---- the facts come from the generated site config ----
check("the facts are read from the config the builder generates, and a missing part is just empty", (() => {
  const f = staticSeoFacts({ business: { name: "A", phone: "1", email: "e", serviceArea: "z" }, brand: { eyebrow: "eb", headline: "h", subheadline: "s" }, seo: { title: "t", description: "d", enabled: false } });
  const empty = staticSeoFacts(undefined);
  return f.businessName === "A" && f.headline === "h" && f.title === "t" && f.seoEnabled === false && staticSeoFacts({ seo: {} }).seoEnabled === true && empty.seoEnabled === true && empty.title === undefined;
})());

// ---- the template's own script never adds a second copy ----
check("app.js adds no second set of share tags or structured data when the page already has them (type, title, description and the data block)", /const present = \(selector\) => Boolean\(document\.head\.querySelector\(selector\)\)/.test(app) && /if \(!present\('meta\[property="og:type"\]'\)\) addMeta/.test(app) && /if \(!present\('meta\[property="og:title"\]'\)\) addMeta/.test(app) && /if \(description && !present\('meta\[property="og:description"\]'\)\) addMeta/.test(app) && /if \(present\('script#nxq-ld'\)\) return;/.test(app) && /script\.id = 'nxq-ld'/.test(app));

// ---- the parked patch ----
const patchPath = "docs/drafts/function-patches/build-business-website.static-seo.patch";
const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
const builder = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
const adopted = /static-seo\.mjs/.test(builder);
check("the parked builder patch exists, touches only the builder, and applies cleanly to today's builder (checked, not applied)", adopted || (patch.length > 0 && (patch.match(/^diff --git/gm) || []).length === 1 && /^diff --git a\/supabase\/functions\/build-business-website\/index\.ts/m.test(patch) && spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0));
check("today's builder does NOT use it yet (the change waits for a guarded deploy)", adopted || !builder.includes("applyStaticSeoToBase64"));
check("the patch keeps the existing options step, adds the real text AFTER it, and never fails a build over it", adopted || (/applyStaticSeoToBase64\(applyStaticOptionsToBase64\(fetched, pageOptions\), staticFacts\)/.test(patch) && /static_seo: staticSeoReport/.test(patch) && !/throw new Error/.test(patch.split("\n").filter((l) => l.startsWith("+")).join("\n"))));
check("the facts are taken from the same generated config the site will use, before index.html is written", adopted || /staticSeoFacts\(buildSiteConfig\(projectRes\.data\.build_plan as JsonRecord, runtimeConfig\)\)/.test(patch));
check("the patch applies TOGETHER with the brand patch, in either order (they edit neighbouring lines of the same builder)", adopted || (() => {
  const brand = "docs/drafts/patches/15_builder_brand.patch"; if (!fs.existsSync(brand)) return true;
  const run = (first, second) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nxq-stack-")); fs.mkdirSync(`${dir}/supabase/functions/build-business-website`, { recursive: true }); fs.copyFileSync("supabase/functions/build-business-website/index.ts", `${dir}/supabase/functions/build-business-website/index.ts`);
    const a = spawnSync("git", ["apply", path.resolve(first)], { cwd: dir, encoding: "utf8" }); const b = spawnSync("git", ["apply", path.resolve(second)], { cwd: dir, encoding: "utf8" }); fs.rmSync(dir, { recursive: true, force: true }); return a.status === 0 && b.status === 0; };
  return run(patchPath, brand) && run(brand, patchPath);
})());
const helper = fs.readFileSync("supabase/functions/_shared/static-seo.mjs", "utf8");
check("the helper never logs, reads the environment or calls the network", !/console\./.test(helper) && !/Deno\.env/.test(helper) && !/process\.env/.test(helper) && !/\bfetch\(/.test(helper));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll static SEO checks passed (offline).");
process.exit(failures ? 1 : 0);
