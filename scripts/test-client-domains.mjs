// Client domains, offline: the free name finder, the exact settings a client enters, and the REAL reconcile-domain function against a pretend database and Netlify.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { domainInstructions, domainRecords, mainAddress, netlifyHost } from "../supabase/functions/_shared/domain-records.mjs";
import { checkDomain, domainIdeas, findDomains, maxIdeas } from "../src/lib/domainFinder.ts";
import { readDnsInstructions } from "../src/lib/domainGuides.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. Name ideas
const ideas = domainIdeas("Maple Street Bakery, LLC", "Chico");
check("the plain name comes first and LLC is left out", ideas[0] === "maplestreetbakery" && !ideas[0].includes("llc"));
check("the town is used, and there are plenty of ideas", ideas.includes("maplestreetbakerychico") && ideas.length >= 18 && ideas.length <= maxIdeas, String(ideas.length));
check("every idea can really be a domain", ["Maple Street Bakery", "Joe's \"Best\" BBQ & Grill", "Caf\u00e9 Ni\u00f1o", "The Co", "A", "X ".repeat(60), "7-Eleven?"].flatMap((name) => domainIdeas(name, "S\u00e3o Paulo")).every((idea) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(idea) && idea.length >= 2 && idea.length <= 63));
check("accents and apostrophes become plain letters", domainIdeas("Caf\u00e9 Ni\u00f1o")[0] === "cafenino" && domainIdeas("Joe's Grill")[0] === "joesgrill");
check("no idea is offered twice", new Set(ideas).size === ideas.length);
check("a name with no letters a .com can hold gives nothing", same(domainIdeas("\u82b1\u5e97"), []) && same(domainIdeas(" !! "), []));
check("a name made only of small words still works", domainIdeas("The Company")[0] === "thecompany");

// 2. Free or taken
const answers = (status) => async () => new Response("{}", { status });
check("not found means free, found means taken, anything else is not a guess", same(await Promise.all([404, 200, 429, 500].map((status) => checkDomain("a.com", undefined, answers(status)))), ["free", "taken", "unknown", "unknown"]));
check("a broken connection is not called free", await checkDomain("a.com", undefined, async () => { throw new TypeError("offline"); }) === "unknown");
let asked = 0;
check("other endings are never guessed or asked", await checkDomain("a.co", undefined, async () => { asked += 1; return new Response("", { status: 404 }); }) === "unknown" && asked === 0);
let open = 0; let most = 0;
const found = await findDomains("Maple Street Bakery", "", undefined, async (url) => { open += 1; most = Math.max(most, open); await new Promise((done) => setTimeout(done, 2)); open -= 1; return new Response("", { status: String(url).endsWith("/maplestreetbakery.com") ? 200 : 404 }); });
check("results keep best first, .com before .net, at most eight questions at a time", found[0].domain === "maplestreetbakery.com" && found[0].state === "taken" && found[1].domain === "maplestreetbakery.net" && found[1].state === "free" && most === 8, String(most));
const csp = /connect-src ([^;]+);/.exec(fs.readFileSync("netlify.toml", "utf8"))[1];
check("the live site is allowed to ask the name lookup, and only it was added", csp === "'self' https://*.supabase.co wss://*.supabase.co https://rdap.verisign.com", csp);

// 3. The settings a client enters
const host = "maple-street.netlify.app";
const main = [{ type: "A", name: "@", value: "75.2.60.5" }, { type: "CNAME", name: "www", value: host }];
check("a main address gets both records, with or without www", same(domainRecords("maplestreet.com", host), main) && same(domainRecords("www.MapleStreet.com", host), main) && mainAddress("www.a.com") === "a.com");
check("a two-part ending is still a main address", same(domainRecords("maplestreet.co.uk", host), main) && same(domainRecords("shop.maplestreet.co.uk", host), [{ type: "CNAME", name: "shop", value: host }]));
check("a longer address gets one record", same(domainRecords("shop.maplestreet.com", host), [{ type: "CNAME", name: "shop", value: host }]));
check("no site address, no made-up settings", same(domainRecords("maplestreet.com", netlifyHost({})), []) && domainInstructions([]) === "" && netlifyHost({ name: "a b" }) === "" && netlifyHost({ name: "maple-street" }) === host && netlifyHost({ default_domain: host }) === host);
const read = readDnsInstructions(domainInstructions(main));
check("the page reads the same records back", same(read.records, main) && /change it instead/.test(read.rest) && /gray/.test(read.rest));
check("an older note stays plain words", same(readDnsInstructions("Automated verification will continue."), { records: [], rest: "Automated verification will continue." }) && same(readDnsInstructions(null), { records: [], rest: "" }));

// 4. The real function
const live = { status: "connected", automation_state: "connected", dns_status: "verified", ssl_status: "active" };
const attached = { custom_domain: "maplestreet.com" };
const scenarios = [
  { name: "new, old database", domain: { status: "owner_review", automation_state: "requested" }, steps: [{ points: false }, {}] },
  { name: "someone else's site", steps: [{ points: "other-shop.netlify.app" }] },
  { name: "lookup down", steps: [{ lookup: 503 }] },
  { name: "certificate not ready", steps: [{ ssl: 422 }] },
  { name: "stopped", domain: { ...live, status: "failed", automation_state: "stopping" }, site: attached, url: "https://maplestreet.com" },
  { name: "stopped, never attached", domain: { status: "failed" }, url: "https://maple-street.netlify.app" },
  { name: "stopped, no site yet", domain: { status: "failed" }, noSite: true },
  { name: "live and fine", domain: live, site: attached },
  { name: "one bad look", domain: live, site: attached, steps: [{ opens: "error" }, {}] },
  { name: "website online, then a domain", url: "https://maple-street.netlify.app", steps: [{}, {}] },
  { name: "refresh cannot be queued", url: "https://maple-street.netlify.app", steps: [{ queueIsDown: true }, {}] },
  { name: "two domains that both think they lead", domain: live, others: [{ domain_name: "mapleonmain.com", ...live }], site: { custom_domain: "mapleonmain.com" }, url: "https://mapleonmain.com", steps: [{}, { look: "domain-2" }] },
  { name: "a new domain takes over", domain: live, others: [{ domain_name: "mapleonmain.com" }], site: attached, url: "https://maplestreet.com", steps: [{ look: "domain-2", points: false }, { look: "domain-2", ssl: 422 }, { look: "domain-2" }] },
  { name: "a name nobody here connected", domain: live, site: { custom_domain: "typed-by-hand.com" }, url: "https://maplestreet.com" },
  { name: "lost", domain: live, site: attached, steps: [{ opens: false }, { opens: "error" }, { points: false }, {}] },
];
const harness = path.resolve("scripts/lib/domain-worker-harness.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "domain-run-"));
const map = path.join(dir, "import-map.json");
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
const run = spawnSync(deno, ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000 });
fs.rmSync(dir, { recursive: true, force: true });
const results = new Map(run.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line)).map((item) => [item.name, item.runs]));
check("every scenario ran", results.size === scenarios.length, run.stderr.slice(0, 600));
if (results.size === scenarios.length) {
  const down = results.get("lookup down")[0];
  check("a lookup that is down is retried, never read as an answer", down.failed && !down.completed && down.row.automation_state === "queued" && !down.web.some((w) => w.startsWith("PATCH")));
  const all = [...results].filter(([name]) => !["lookup down", "refresh cannot be queued"].includes(name)).flatMap(([, runs]) => runs);
  check("no other run failed or left its job open", all.every((r) => r.status === 200 && r.completed && !r.failed), JSON.stringify(all.find((r) => r.status !== 200)?.body));
  const attaches = (r) => r.web.some((w) => w.startsWith("PATCH") || w.startsWith("POST"));
  const [asks, connects] = results.get("new, old database");
  check("a new domain needs no person: the client gets the exact settings right away, and nothing is attached before they work", !attaches(asks) && asks.row.automation_state === "action_required" && asks.row.status === "waiting_dns" && asks.nextMinutes === 15 && same(readDnsInstructions(asks.row.dns_instructions).records, main) && same(asks.notices, ["business_domain_action_required"]));
  check("once it points here it says connected everywhere, with a check a day later", attaches(connects) && connects.row.status === "connected" && connects.row.automation_state === "connected" && connects.row.ssl_status === "active" && connects.row.url === "https://maplestreet.com" && connects.nextMinutes === 1440 && connects.notices.at(-1) === "business_domain_connected");
  check("a domain that points at another website is never attached to this one", !attaches(results.get("someone else's site")[0]));
  check("pointing here without a certificate yet is not called connected", results.get("certificate not ready")[0].row.automation_state === "action_required");
  const [stop] = results.get("stopped");
  check("a domain the owner stops comes off the website, which keeps its own address", stop.web.filter((w) => w.startsWith("PATCH")).length === 1 && stop.row.automation_state === "stopped" && stop.row.automation_enabled === false && stop.row.url === "https://maple-street.netlify.app" && stop.row.watched === stop.row.url && stop.notices.length === 0);
  check("stopping one that was never attached changes nothing at Netlify", ["stopped, never attached", "stopped, no site yet"].every((name) => { const [r] = results.get(name); return !attaches(r) && r.row.automation_state === "stopped" && r.row.automation_enabled === false; }));
  const [fine] = results.get("live and fine");
  check("a live domain that opens is only looked at", fine.web.every((w) => w.startsWith("GET")) && fine.row.automation_state === "connected" && fine.nextMinutes === 1440 && fine.notices.length === 0);
  const [first, second] = results.get("website online, then a domain");
  check("a website that is online gets its site map and main addresses renewed once when its domain connects", first.refresh.length === 1 && first.refresh[0].target_job_type === "website_project_seo_refresh" && first.refresh[0].target_project_id === "project-1" && first.refresh[0].target_payload.execution_target === "edge" && second.refresh.length === 0, JSON.stringify(first.refresh));
  check("a stopped domain gives the website its own address back everywhere; without a website or a change nothing is queued", stop.refresh.length === 1 && ["new, old database", "stopped, never attached", "stopped, no site yet", "live and fine", "one bad look", "lost"].every((name) => results.get(name).every((r) => name === "lost" || r.refresh.length === 0)));
  const [broken, retried] = results.get("refresh cannot be queued");
  check("a refresh that cannot be queued fails the job, and the next try does it", broken.failed && broken.row.automation_state !== "connected" && broken.row.url === "https://maple-street.netlify.app" && retried.completed && retried.refresh.length === 1 && retried.row.automation_state === "connected" && retried.refresh[0].target_idempotency_key === broken.refresh[0].target_idempotency_key);
  const [yields, leads] = results.get("two domains that both think they lead");
  check("only one domain leads: the other one stops instead of taking the website back", !attaches(yields) && !attaches(leads) && leads.attached === "mapleonmain.com" && same(leads.all, ["maplestreet.com replaced failed false", "mapleonmain.com connected connected true"]) && leads.row.url === "https://mapleonmain.com", JSON.stringify(leads));
  const [waits, taken, done] = results.get("a new domain takes over");
  check("the old domain keeps the website until the new one points here, and stops the moment it is replaced", waits.attached === "maplestreet.com" && waits.all[0] === "maplestreet.com connected connected true" && taken.attached === "mapleonmain.com" && taken.all[0] === "maplestreet.com replaced failed false" && done.all[1] === "mapleonmain.com connected connected true" && done.row.url === "https://mapleonmain.com" && done.refresh.length === 1, JSON.stringify([waits.all, taken.all, done.all]));
  const [own] = results.get("a name nobody here connected");
  check("an address that is not one of the client's domains never makes theirs stop", own.attached === "maplestreet.com" && own.row.automation_state === "connected");
  const [hiccup, back] = results.get("one bad look");
  check("one bad look alarms nobody and is looked at again in 15 minutes", hiccup.row.automation_state === "connected" && hiccup.row.ssl_status === "active" && hiccup.nextMinutes === 15 && hiccup.notices.length === 0 && back.row.dns_status === "verified" && back.nextMinutes === 1440);
  const [, lost, still, again] = results.get("lost");
  check("two bad looks tell the client once, with the settings to check", lost.row.automation_state === "action_required" && lost.row.status === "waiting_dns" && readDnsInstructions(lost.row.dns_instructions).records.length === 2 && lost.notices.length === 1 && still.notices.length === 1);
  check("a repaired domain goes back to connected by itself", again.row.automation_state === "connected" && again.row.status === "connected" && again.notices.at(-1) === "business_domain_connected");
}
console.log(failures ? `\n${failures} client domain check(s) FAILED.` : "\nAll client domain checks passed.");
process.exit(failures ? 1 : 0);
