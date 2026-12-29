// Offline test: the files the build writes for search engines, AI assistants and link previews (src/lib/publicPages.ts, written by vite.config.ts) say what the pages themselves say.
import fs from "node:fs";
import { infoPages } from "../src/lib/legalContent.ts";
import { pageTitleFor } from "../src/lib/pageMeta.ts";
import { pageHtml, publicPages, realAddress, robotsTxt, sitemapXml, versionJson } from "../src/lib/publicPages.ts";
import { readFindings } from "../supabase/functions/_shared/website-check.mjs";
import { publicPageWords } from "./lib/public-page-words.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed += 1; };
const read = (file) => fs.readFileSync(file, "utf8");
const shell = read("index.html");
const plain = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const page = (path) => publicPages.find((item) => item.path === path);
const heading = (file) => plain(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(read(file))[1]);

const [, brandName, company] = /^(.+) by (.+) \|/.exec(page("/").title);
check("titles are the ones the pages show themselves", publicPages.every((item) => item.title === (infoPages[item.path.slice(1)] ? `${infoPages[item.path.slice(1)].title} | ${brandName}` : pageTitleFor(item.path, { product: brandName, company }))));
check("headlines are the ones on the pages", page("/").heading === heading("src/pages/PublicHome.tsx") && page("/plans").heading === heading("src/pages/PublicPlans.tsx") && page("/examples").heading === heading("src/pages/PublicExamples.tsx")
  && Object.entries(infoPages).every(([slug, info]) => page(`/${slug}`).heading === info.title && page(`/${slug}`).description === info.intro));
check("the home page keeps the title and description index.html already has", pageHtml(shell, page("/"), "<h1>x</h1>").includes(/<title>[^<]*<\/title>/.exec(shell)[0]) && shell.includes(`content="${page("/").description}"`));
check("every page has a route in the app", publicPages.every((item) => read("src/App.tsx").includes(`path === "${item.path}"`)));
const words = await publicPageWords(publicPages.map((item) => item.path));
const files = publicPages.map((item) => pageHtml(shell, item, words[item.path], "https://www.example.com"));
const body = (path) => plain(words[path].replace(/></g, "> <")).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
check("every file has one title, one description, one headline and links to all other pages", files.every((html, index) => (html.match(/<title>/g) || []).length === 1 && (html.match(/<h1>/g) || []).length === 1 && (html.match(/name="description"/g) || []).length === 1
  && publicPages.every((other, at) => at === index || html.includes(`<a href="${other.path}">`))));
check("the main address is on every page with a file of its own, and never on the home file, which also answers other addresses", files.every((html, index) => html.includes(`<link rel="canonical" href="https://www.example.com${publicPages[index].path}" />`) === (publicPages[index].path !== "/")) && !pageHtml(shell, page("/plans"), words["/plans"]).includes("canonical"));
check("shared links get a picture and search engines learn who is behind the site, on the real domain only", files.every((html) => html.includes('<meta property="og:image" content="https://www.example.com/share.jpg" />') && html.includes('"@type":"Organization"')) && !/og:image|ld\+json/.test(pageHtml(shell, page("/plans"), "<h1>x</h1>")) && fs.statSync("public/share.jpg").size < 300_000);
const own = files.map((html) => readFindings({ html, headers: new Headers(), ms: 100, robots: robotsTxt("https://www.example.com"), siteMap: true, year: new Date().getUTCFullYear() }).findings.filter((item) => item.state !== "fine").map((item) => item.key));
check("our own public pages pass our own website check", own[0].length === 0 && own.every((keys) => keys.every((key) => key === "contact")), JSON.stringify(own));
check("each page's own headline is in its words", publicPages.every((item) => words[item.path].includes(`<h1>${item.heading}</h1>`)));
check("the information pages are there word for word", Object.entries(infoPages).every(([slug, info]) => info.sections.every((part) => [part.heading, ...(part.paragraphs || []), ...(part.bullets || [])].every((line) => body(`/${slug}`).includes(line.replace(/\s+/g, " "))))));
check("the plans page names every plan with its price and its list", ["Starter", "Growth", "Intelligence", "Enterprise"].every((name) => words["/plans"].includes(`<h3>${name}</h3>`)) && (words["/plans"].match(/<p>\$\d+\+?\/mo<\/p>/g) || []).length === 4 && (words["/plans"].match(/<li>/g) || []).length > 15);
check("the comparison on the home page stays a table", /<table><tr><th>Capability<\/th>/.test(words["/"]));
check("the made-up numbers of the sample portal are not told as facts", !/visitors today|Leads this month|Example Dental/.test(words["/"]));
const inside = /<div id="root"><!--words--><div class="nxq-words">[\s\S]*<\/div><!--\/words--><\/div>/;
check("the words are hidden for visitors with scripts and shown to readers without, so the look does not change", files.every((html) => inside.test(html) && html.includes("<style>.nxq-words{display:none}</style><noscript><style>.nxq-words{display:block;")));
check("the words carry no script, no form and no picture", files.every((html, index) => !/<(script|form|input|img|iframe|button)/i.test(words[publicPages[index].path])));
const odd1 = pageHtml(shell, { path: "/x", title: 'A & "B" <c>', heading: "<img>", description: '"><script>' }, "<h1>x</h1>");
check("special characters are made safe", odd1.includes("A &amp; &quot;B&quot; &lt;c&gt;") && !odd1.includes('"><script>'));
let stopped = false;
try { pageHtml(shell.replace('<div id="root"></div>', ""), page("/"), "<h1>x</h1>"); } catch { stopped = true; }
check("PLANTED BUG caught: a changed index.html stops the build instead of shipping empty pages", stopped);

check("a test address is not offered to search engines, a real one is", realAddress("https://some-site.netlify.app") === null && realAddress("http://example.com") === null && realAddress(undefined) === null && realAddress("https://www.example.com/") === "https://www.example.com");
check("robots.txt keeps the signed-in areas out and names the page list only on a real address", ["Disallow: /owner", "Disallow: /client"].every((line) => robotsTxt(null).split("\n").includes(line)) && !robotsTxt(null).includes("Sitemap") && robotsTxt("https://example.com").includes("Sitemap: https://example.com/sitemap.xml"));
check("no public page is blocked by robots.txt", publicPages.every((item) => !item.path.startsWith("/owner") && !item.path.startsWith("/client")));
check("the page list names every public page once", publicPages.every((item) => sitemapXml("https://example.com").split(`<loc>https://example.com${item.path}</loc>`).length === 2));

const sha = "0123456789abcdef0123456789abcdef01234567";
check("the version file reads both ways of writing the repository", ["https://github.com/some-company/some-app", "git@github.com:some-company/some-app.git"].every((REPOSITORY_URL) => JSON.parse(versionJson({ COMMIT_REF: sha, BRANCH: "a/b", REPOSITORY_URL })).repository === "some-company/some-app"));
const odd = versionJson({ COMMIT_REF: "HEAD", BRANCH: "<b>", REPOSITORY_URL: "https://user:pretend-pass@example.com/x/y", SOME_KEY: "pretend-secret" });
check("the version file never passes on anything unexpected", odd === '{"commit":null,"branch":null,"repository":null}\n');
const signedIn = versionJson({ COMMIT_REF: sha, BRANCH: "main", REPOSITORY_URL: "https://user:pretend-pass@github.com/some-company/some-app" });
check("a password inside the repository address stays out of the version file", !signedIn.includes("pretend-pass"));
check("the build writes these files", ["pageHtml(shell, page, words[page.path], address)", "'robots.txt'", "'sitemap.xml'", "'version.json'"].every((text) => read("vite.config.ts").includes(text)));
console.log(failed ? `\n${failed} public page check(s) failed.` : "\nAll public page checks passed.");
process.exit(failed ? 1 : 0);
