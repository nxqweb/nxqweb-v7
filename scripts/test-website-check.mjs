// The free website check: which addresses may be opened, what the report says about pages with known faults, the limits, and that everything is still switched off.
// Offline: the real rules with a pretend internet. Our own example websites are checked as well: we may not offer advice our own sites don't follow.
import fs from "node:fs";
import { checkWebsite, frontPage, LIMITS, OUR_NAME, publicNumber, readFindings, turnsUsAway } from "../supabase/functions/_shared/website-check.mjs";
import { edgeFunctionManifest } from "./edge-function-manifest.mjs";
import { exampleSites } from "../src/lib/exampleSites.ts";

let failures = 0;
const check = (name, ok, detail = "") => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => fs.readFileSync(file, "utf8");

// ---- which addresses may be opened
const good = { "example-shop.com": "example-shop.com", " Https://WWW.Shop.co.uk/about?x=1#y ": "www.shop.co.uk", "http://shop.com": "shop.com", "bücher.de": "xn--bcher-kva.de", "shop.com.": "shop.com" };
check("a typed address becomes the front page of that site, over a safe connection", Object.entries(good).every(([typed, host]) => frontPage(typed)?.href === `https://${host}/`), JSON.stringify(Object.keys(good).map((typed) => frontPage(typed)?.href)));
const bad = ["", "  ", "hello", "a b.com", "me@shop.com", "https://user:pw@shop.com", "shop.com:8080", "ftp://shop.com", "javascript:alert(1)", "file:///etc/passwd", "localhost", "printer.local", "db.internal", "127.0.0.1", "2130706433", "0x7f.1", "0177.0.0.1", "[::1]", "https://[::ffff:10.0.0.1]/", "metadata.google.internal", "169.254.169.254", "x.example", "x".repeat(301), null, 5, {}, ["shop.com:1"]];
check("anything that is not the name of a public website is refused", bad.every((typed) => frontPage(typed) === null), JSON.stringify(bad.filter((typed) => frontPage(typed))));
const inside = ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.9.9", "192.168.1.1", "192.0.0.1", "198.18.0.1", "203.0.113.9", "224.0.0.1", "255.255.255.255", "999.1.1.1", "::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1", "2001:db8::1", "2001::1", "2002:a00:1::", "", "x"];
const outside = ["8.8.8.8", "172.32.0.1", "192.169.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450:4001:81b::200e", "2001:4860:4860::8888"];
check("numbers of private networks are never opened, public ones are", inside.every((ip) => !publicNumber(ip)) && outside.every(publicNumber), JSON.stringify([inside.filter(publicNumber), outside.filter((ip) => !publicNumber(ip))]));

// ---- what the report says
const words = "We groom dogs of every size in Fresno, with a wash, a cut and a treat at the end. Bring your friend by on any weekday, we open at nine and close at six. ";
const goodPage = `<!doctype html><html lang="en"><head><title>Dog grooming &amp; baths | Happy Paws</title><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="description" content="Dog grooming in Fresno, from a quick wash to a full cut."><meta property="og:image" content="https://x.com/a.png"><script type="application/ld+json">{}</script></head><body><main><h1>Happy dogs</h1><p>${words}</p><img src="/a.jpg" alt="A clean dog"><a href="tel:+15555550100">Call us</a></main><footer>&copy; 2020-2026 Happy Paws</footer></body></html>`;
const headers = (more = {}) => new Headers({ "content-type": "text/html; charset=utf-8", ...more });
const look = (html, more = {}) => readFindings({ html, headers: headers(), ms: 300, robots: "", siteMap: true, year: 2026, ...more });
const stateOf = (report, key) => report.findings.find((item) => item.key === key)?.state;
const fresh = look(goodPage);
check("a good page has nothing to fix", fresh.findings.every((item) => item.state === "fine") && fresh.findings.length === 16, JSON.stringify(fresh.findings.filter((item) => item.state !== "fine")));
check("the title is shown the way people see it", fresh.title === "Dog grooming & baths | Happy Paws");
// One fault at a time: exactly that finding turns, nothing else.
const faults = {
  findable: [goodPage.replace("<head>", '<head><meta name="robots" content="noindex">')], phone: [goodPage.replace(/<meta name="viewport"[^>]*>/, "")], title: [goodPage.replace(/<title>.*?<\/title>/, "<title>Home</title>")],
  contact: [goodPage.replace(/<a href="tel[^>]*>Call us<\/a>/, "")], words: [goodPage.replace(words, "Hi.")], fast: [goodPage, { ms: 2_500 }], description: [goodPage.replace(/<meta name="description"[^>]*>/, "")],
  safe_parts: [goodPage.replace('src="/a.jpg"', 'src="http://x.com/a.jpg"')], headline: [goodPage.replace(/h1>/g, "h2>")], pictures: [goodPage.replace(' alt="A clean dog"', "")], share: [goodPage.replace(/<meta property="og:image"[^>]*>/, "")],
  business_details: [goodPage.replace(/<script type="application.*?<\/script>/, "")], site_map: [goodPage, { siteMap: false }], ai_readers: [goodPage, { robots: "User-agent: GPTBot\nUser-agent: OAI-SearchBot\nDisallow: /" }], language: [goodPage.replace(' lang="en"', "")], year: [goodPage.replace("2020-2026", "2020-2023")],
};
const turned = Object.entries(faults).map(([key, [html, more]]) => [key, look(html, more).findings.filter((item) => item.state !== "fine").map((item) => item.key)]);
check("each fault gives exactly its own finding", turned.every(([key, keys]) => same(keys, [key])), JSON.stringify(turned.filter(([key, keys]) => !same(keys, [key]))));
check("search engines turned away by a header or robots.txt count too", stateOf(look(goodPage, { headers: headers({ "x-robots-tag": "noindex" }) }), "findable") === "fix" && stateOf(look(goodPage, { robots: "User-agent: *\nDisallow: /" }), "findable") === "fix" && stateOf(look(goodPage, { robots: "User-agent: *\nDisallow: /admin" }), "findable") === "fine");
check("a decorative picture with an empty description and a counting pixel are fine", stateOf(look(goodPage.replace("</main>", '<img src="/b.png" alt=""><img src="/p.gif" width="1" height="1"></main>')), "pictures") === "fine");
check("no pictures and no year at the bottom: nothing is said about them", same(["pictures", "year"].map((key) => stateOf(look(goodPage.replace(/<img[^>]*>/, "").replace(/&copy;[^<]*/, "")), key)), [undefined, undefined]));
const drawn = look('<!doctype html><html lang="en"><head><title>Happy Paws grooming</title><script type="module">import("/app.js")</script></head><body><div id="root"></div></body></html>');
check("a page drawn by a script: we say we can't see its headline, pictures and contact, not that they are missing", ["headline", "pictures", "contact"].every((key) => stateOf(drawn, key) === "unsure") && stateOf(drawn, "words") === "fix");
const nasty = { "tags that never end": "<a <img <meta ".repeat(100_000), "links that never close": "<a>".repeat(400_000), "comments that never end": "<!-- ".repeat(300_000), "scripts that never end": "<script>".repeat(180_000), "quotes that never end": '<a href="'.repeat(160_000), "quotes and ends": `<a ${`x="' `.repeat(200_000)}>`.repeat(1), "spaces": `©${" ".repeat(1_400_000)}<meta name${" ".repeat(50_000)}`, "signs": "&#x".repeat(400_000), "one tag with a million names": `<img ${"a = ".repeat(300_000)}>`, "copyright": "copyright ".repeat(140_000) };
const times = Object.entries(nasty).map(([name, html]) => { const began = performance.now(); look(html); return [name, Math.round(performance.now() - began)]; });
check("a page made to keep the checker busy is still read quickly", times.every(([, ms]) => ms < 1_500), JSON.stringify(times));
check("a sign for bigger inside a value does not end the tag", look(goodPage.replace('<img src="/a.jpg"', '<img title="a > b" src="/a.jpg"')).findings.every((item) => item.state === "fine"));

// ---- one check with a pretend internet
function internet(pages, { numbers = {}, limits = {} } = {}) {
  const log = { opened: [], reserved: [] };
  return { log, deps: {
    year: 2026,
    async reserve(what, who, limit, seconds) { log.reserved.push([what, who, limit, seconds]); return !limits[what]; },
    async numbers(host) { return numbers[host] ?? ["93.184.215.14"]; },
    async get(url) {
      log.opened.push(url.href);
      const page = pages[url.href];
      if (page instanceof Error) throw page;
      const [status, more, text] = page ?? [404, {}, "<h1>nothing</h1>"];
      return { status, headers: headers(more), text, ms: 200 };
    },
  } };
}
const ask = async (address, pages, more) => { const net = internet(pages, more); return { answer: await checkWebsite({ address }, net.deps), ...net.log }; };
const slow = Object.assign(new Error("late"), { name: "TimeoutError" });
{
  const { answer, opened, reserved } = await ask("Shop.com/deep/page", { "https://shop.com/": [301, { location: "https://www.shop.com/" }, ""], "https://www.shop.com/": [200, {}, goodPage], "https://www.shop.com/robots.txt": [200, { "content-type": "text/plain" }, "User-agent: *\nAllow: /\nSitemap: https://www.shop.com/map.xml"] });
  check("a normal site: the front page after its redirect, robots.txt, and a report", answer.ok && answer.address === "www.shop.com" && answer.findings.every((item) => item.state === "fine") && same(opened, ["https://shop.com/", "https://www.shop.com/", "https://www.shop.com/robots.txt"]), JSON.stringify({ answer, opened }));
  check("four counters are asked before anything is opened", same(reserved, [["visitor", "hour", LIMITS.visitorHour, 3600], ["visitor", "day", LIMITS.visitorDay, 86400], ["site", "shop.com", LIMITS.siteHour, 3600], ["all", "day", LIMITS.allDay, 86400]]), JSON.stringify(reserved));
}
for (const [what, reason] of [["visitor", "too_many"], ["site", "site_busy"], ["all", "busy"]]) {
  const { answer, opened } = await ask("shop.com", { "https://shop.com/": [200, {}, goodPage] }, { limits: { [what]: true } });
  check(`the limit "${what}" stops the check before anything is opened`, answer.reason === reason && !opened.length);
}
{
  const net = internet({ "https://shop.com/": [200, {}, goodPage] });
  net.deps.reserve = async () => { throw new Error("down"); };
  const failed = await checkWebsite({ address: "shop.com" }, net.deps).then(() => false, () => true);
  check("broken counters open nothing", failed && !net.log.opened.length);
}
const reasons = [
  ["a typing mistake costs none of the visitor's checks", "not a site", {}, {}, "bad_address", 0],
  ["a name that does not exist", "nope.com", {}, { numbers: { "nope.com": [], "www.nope.com": [] } }, "not_found", 0],
  ["a public name that points inside a private network", "sneaky.com", { "https://sneaky.com/": [200, {}, goodPage] }, { numbers: { "sneaky.com": ["93.184.215.14", "10.0.0.5"] } }, "not_public", 0],
  ["a redirect to a private network", "shop.com", { "https://shop.com/": [302, { location: "https://169.254.169.254/latest" }, ""] }, {}, "not_public", 1],
  ["a redirect to a name that points inside", "shop.com", { "https://shop.com/": [302, { location: "https://sneaky.com/" }, ""] }, { numbers: { "sneaky.com": ["192.168.0.2"] } }, "not_public", 1],
  ["a redirect to another port", "shop.com", { "https://shop.com/": [302, { location: "https://shop.com:8443/" }, ""] }, {}, "not_public", 1],
  ["a redirect to an unsafe address", "www.shop.com", { "https://www.shop.com/": [302, { location: "http://www.shop.com/" }, ""] }, {}, "not_safe", 1],
  ["a circle", "shop.com", { "https://shop.com/": [302, { location: "/" }, ""] }, {}, "goes_in_circles", 5],
  ["no safe connection, with and without www", "shop.com", { "https://shop.com/": new TypeError("tls"), "https://www.shop.com/": new TypeError("tls") }, {}, "not_safe", 2],
  ["a site that never answers", "shop.com", { "https://shop.com/": slow }, {}, "too_slow", 1],
  ["a site that turns robots away", "shop.com", { "https://shop.com/": [403, {}, "no"] }, {}, "not_let_in", 1],
  ["an error page", "shop.com", { "https://shop.com/": [500, {}, "oh no"] }, {}, "error_page", 1],
  ["a file", "shop.com", { "https://shop.com/": [200, { "content-type": "application/pdf" }, "%PDF"] }, {}, "not_a_page", 1],
  ["a site that asks our checker to stay out", "shop.com", { "https://shop.com/": [200, {}, goodPage], "https://shop.com/robots.txt": [200, { "content-type": "text/plain" }, `User-agent: ${OUR_NAME}\nDisallow: /`] }, {}, "asked_us_not_to", 2],
];
const seenReasons = new Set(["too_many", "site_busy", "busy", "unavailable"]);
for (const [name, address, pages, more, reason, opens] of reasons) {
  const { answer, opened, reserved } = await ask(address, pages, more);
  seenReasons.add(answer.reason);
  check(`${name}: "${reason}"`, answer.ok === false && answer.reason === reason && opened.length === opens && (reason !== "bad_address" || !reserved.length), JSON.stringify({ answer, opened }));
}
{
  const { answer } = await ask("shop.com", { "https://www.shop.com/": [200, {}, goodPage] }, { numbers: { "shop.com": [] } });
  check("a site that only opens with www is checked, and told so first", answer.ok && same(answer.findings[0], { key: "without_www", state: "fix" }));
  check("no site map and an error page in its place: said once", stateOf(answer, "site_map") === "fix");
}
check("a rule for another robot does not keep us out", !turnsUsAway("User-agent: GPTBot\nDisallow: /") && !turnsUsAway("User-agent: *\nDisallow: /") && turnsUsAway(`User-agent: a\nUser-agent: ${OUR_NAME}\nDisallow: /`) && !turnsUsAway(`User-agent: ${OUR_NAME}\nDisallow:\n\nUser-agent: b\nDisallow: /`));

// ---- our own example websites follow the advice
const own = exampleSites.map((site) => { const html = read(`public/examples/${site.slug}/index.html`); return [site.slug, look(html, { year: new Date().getUTCFullYear() }).findings.filter((item) => item.state !== "fine").map((item) => item.key)]; });
// Hidden from search engines on purpose (they are made up), and the builder adds the business details and nothing for sharing yet.
const expected = ["findable", "share", "business_details"];
check("our own example websites follow the rest of the advice", own.length > 5 && own.every(([, keys]) => keys.every((key) => expected.includes(key))), JSON.stringify(own));

// ---- the words on the page
const source = read("src/lib/websiteCheck.ts").replace(/import \{ supabase \}[^\n]*/, "const supabase = null;");
const { stripTypeScriptTypes } = await import("node:module");
const page = await import(`data:text/javascript,${encodeURIComponent(stripTypeScriptTypes(source))}`);
const allKeys = ["without_www", ...fresh.findings.map((item) => item.key)];
check("every finding has words, and there are no words for nothing", same([...allKeys].sort(), [...page.findingKeys].sort()), JSON.stringify([allKeys, page.findingKeys]));
check("every reason has its own words, and no others", same([...seenReasons].sort(), [...page.problemKeys].sort()), JSON.stringify([[...seenReasons], page.problemKeys]));
const said = [...page.findingKeys.flatMap((key) => [0, 1, 7, 2024].flatMap((count) => Object.values(page.wordsFor({ key, state: "fix", count })))), ...page.problemKeys.map(page.problemText)];
check("plain words: no dashes as pauses, no promises about places in search results", said.every((text) => !/[\u2013\u2014]|rank|#1|first page of|guarantee|undefined|NaN/i.test(text)), said.filter((text) => /[\u2013\u2014]|rank|guarantee|undefined|NaN/i.test(text)).join(" / "));
check("one picture and more pictures read right", page.wordsFor({ key: "pictures", state: "fix", count: 1 }).fix === "1 picture has no description" && page.wordsFor({ key: "pictures", state: "fix", count: 3 }).fix === "3 pictures have no description");
const shown = page.readAnswer({ ok: true, address: "shop.com", title: 5, findings: [{ key: "year", state: "fix", count: 2020 }, { key: "constructor", state: "fix" }, { key: "phone", state: "maybe" }, null, { key: "phone", state: "fix" }] });
check("only known findings are shown, the most useful first", same(shown.report?.findings.map((item) => item.key), ["phone", "year"]) && shown.report.title === "");
check("a broken answer is a plain sentence", [null, "x", {}, { ok: true }, { ok: true, address: "a", findings: [] }, { ok: false, reason: "toString" }].every((data) => page.readAnswer(data).problem === page.problemText("unavailable")));

// ---- still switched off, and wired for the day it isn't
const app = read("src/App.tsx");
const draft = read("docs/drafts/functions/check-any-website/index.ts");
check("the switch is off, and off means no page, no link, no search entry and no line in the privacy policy", /export const websiteCheckOn: boolean = false;/.test(read("src/lib/websiteCheckConfig.ts")) && app.includes('if (websiteCheckOn && path === "/website-check")')
  && read("src/pages/PublicHome.tsx").includes('{websiteCheckOn ? <p className="px-more" data-px-reveal><a href="/website-check">') && read("src/lib/publicPages.ts").includes("...(websiteCheckOn ? [{ path: \"/website-check\"") && read("src/lib/legalContent.ts").includes("...(websiteCheckOn ? [{ heading: \"The free website check\""));
const timer = read("docs/drafts/migrations/91_clear_old_counters.sql");
check("draft 91 clears the counters every hour, with the clean-up that already exists", timer.includes("select cron.schedule('nxq-clear-old-counters-hourly', '37 * * * *', 'select public.cleanup_expired_nxq_ingress_capacity_windows();');") && read("supabase/migrations/204_atomic_ingress_capacity_reservations.sql").includes("function public.cleanup_expired_nxq_ingress_capacity_windows()"));
check("the function is still only a draft", !edgeFunctionManifest.some((item) => item.name === "check-any-website") && !fs.existsSync("supabase/functions/check-any-website"));
check("the function never follows a redirect by itself, stops reading at the limit and never logs the address", /redirect: "manual"/.test(draft) && /while \(size < most\)/.test(draft) && (draft.match(/console\./g) || []).length === 1 && !/console\.[a-z]+\([^)]*(payload|address|error\.message)/.test(draft));

if (failures) { console.error(`${failures} website check test(s) failed.`); process.exit(1); }
console.log("Website check: all passed.");
