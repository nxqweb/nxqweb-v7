// Offline test: the small files the build writes for search engines and link previews (src/lib/publicPages.ts, written by vite.config.ts) say what the pages themselves say.
import fs from "node:fs";
import { infoPages } from "../src/lib/legalContent.ts";
import { pageTitleFor } from "../src/lib/pageMeta.ts";
import { pageHtml, publicPages, realAddress, robotsTxt, sitemapXml, versionJson } from "../src/lib/publicPages.ts";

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
check("the home page keeps the title and description index.html already has", pageHtml(shell, page("/")).includes(/<title>[^<]*<\/title>/.exec(shell)[0]) && shell.includes(`content="${page("/").description}"`));
check("every page has a route in the app", publicPages.every((item) => read("src/App.tsx").includes(`path === "${item.path}"`)));
const files = publicPages.map((item) => pageHtml(shell, item));
check("every file has one title, one description, one headline and links to all other pages", files.every((html, index) => (html.match(/<title>/g) || []).length === 1 && (html.match(/<h1>/g) || []).length === 1 && (html.match(/name="description"/g) || []).length === 1
  && publicPages.every((other, at) => at === index || html.includes(`<a href="${other.path}">`))));
check("the words are only for readers without scripts, so the look does not change", files.every((html) => html.replace(/\s*<noscript><h1>[\s\S]*?<\/noscript>/, "").includes('<div id="root"></div>') && /<noscript><h1>[\s\S]*<\/noscript>/.test(html)));
check("special characters are made safe", pageHtml(shell, { path: "/x", title: 'A & "B" <c>', heading: "<img>", description: '"><script>' }).includes("A &amp; &quot;B&quot; &lt;c&gt;") && !pageHtml(shell, { path: "/x", title: "x", heading: "<img>", description: '"><script>' }).includes("<img>"));
let stopped = false;
try { pageHtml(shell.replace('<div id="root"></div>', ""), page("/")); } catch { stopped = true; }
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
check("the build writes these files", ["pageHtml(shell, page)", "'robots.txt'", "'sitemap.xml'", "'version.json'"].every((text) => read("vite.config.ts").includes(text)));
console.log(failed ? `\n${failed} public page check(s) failed.` : "\nAll public page checks passed.");
process.exit(failed ? 1 : 0);
