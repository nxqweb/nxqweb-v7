// Offline test: "Google and local search" (/client/google): business details in one place, the check-up, copy text, the words of the Google connection, and that all of it is off.
// The database halves are drafts 44 and 45 (sidecar tests in the local full-schema harness); the Google function has its own test (scripts/test-google-business.mjs).
import fs from "node:fs";
import * as facts from "../src/lib/businessFacts.ts";
import * as profile from "../src/lib/googleProfile.ts";
import * as core from "../docs/drafts/functions/google-business/core.ts";
import { businessFactsForSite } from "../supabase/functions/_shared/business-facts.mjs";
import { localBusinessData } from "../supabase/functions/_shared/local-seo.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const full = { ...facts.emptyFacts, name: "Maple Bikes", phone: "(512) 555-0100", website: "https://maplebikes.example", description: "We repair and tune bikes for people who ride to work, to school and for fun, with same-day help for flat tires and brakes in Austin.", customersVisit: true, addressLine: "1 Main St", city: "Austin", region: "TX", postal: "78701", hours: [{ weekday: 1, start: "09:00", end: "17:00" }] };
const tone = (change, key, url = "https://g.page/r/a/review") => facts.checkFacts({ ...full, ...change }, url).find((item) => item.key === key)?.tone;

// ---- the week editor
const weeks = [[], full.hours, [{ weekday: 5, start: "18:00", end: "24:00" }, { weekday: 6, start: "00:00", end: "02:00" }], [{ weekday: 0, start: "00:00", end: "03:00" }, { weekday: 6, start: "20:00", end: "24:00" }], Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: "00:00", end: "24:00" })), [{ weekday: 2, start: "09:00", end: "12:00" }, { weekday: 2, start: "13:00", end: "24:00" }]];
check("every kind of week survives the editor (late nights, week end, open all day, lunch break, closing at midnight)", weeks.every((hours) => JSON.stringify(facts.weekToHours(facts.hoursToWeek(hours))) === JSON.stringify(hours)));
check("a late night is one line in the editor, not two", facts.hoursToWeek(weeks[2])[5][0].end === "02:00" && facts.hoursToWeek(weeks[2])[6].length === 0);
const week = (day, periods) => Array.from({ length: 7 }, (_, index) => (index === day ? periods : []));
check("missing, equal and overlapping times are caught in plain words", /choose both/.test(facts.weekProblem(week(1, [{ start: "", end: "10:00" }]))) && /the same/.test(facts.weekProblem(week(1, [{ start: "09:00", end: "09:00" }]))) && /overlap/.test(facts.weekProblem(week(1, [{ start: "09:00", end: "13:00" }, { start: "12:00", end: "15:00" }]))) && facts.weekProblem(week(1, [{ start: "00:00", end: "00:00" }])) === "");
check("a late night that runs into the next morning's opening is caught too", /Saturday: two/.test(facts.weekProblem(Array.from({ length: 7 }, (_, i) => (i === 5 ? [{ start: "18:00", end: "04:00" }] : i === 6 ? [{ start: "03:00", end: "10:00" }] : [])))));

// ---- saving rules equal the database's
check("good details have no problem", facts.factsProblem(full) === "" && facts.factsProblem({ ...facts.emptyFacts, name: "Ab" }) === "");
check("each bad detail is refused in plain words", [{ name: "" }, { name: "<b>x</b>" }, { phone: "call me" }, { website: "http://a.example" }, { website: "https://u@a.example" }, { description: "x".repeat(751) }, { country: "USA" }].every((change) => facts.factsProblem({ ...full, ...change }) !== ""));
const sql44 = read("docs/drafts/migrations/44_business_facts.sql");
check("the page sends exactly the fields the database reads", Object.keys(facts.factsToRow(full)).every((key) => sql44.includes(`'${key}'`)) && Object.keys(facts.factsToRow(full)).length === 13);
const back = facts.factsStateFromRow({ saved: facts.factsToRow(full), suggested: null, review_url: "javascript:x" });
check("saved details come back the same, and odd answers never crash", JSON.stringify(back.saved) === JSON.stringify(full) && back.reviewUrl === "" && [null, 5, [], "x"].every((value) => facts.factsStateFromRow(value).saved === null));
check("database errors never leak raw text", !/relation|constraint/.test(facts.friendlyFactsError('violates check constraint "x"')) && facts.friendlyFactsError("The website must start with https://").startsWith("The website"));

// ---- the check-up follows Google's rules
check("a complete business has nothing to fix", facts.checkSummary(facts.checkFacts(full, "https://g.page/r/a/review")) === "Everything we can check looks good.", facts.checkSummary(facts.checkFacts(full, "https://g.page/r/a/review")));
check("a name stuffed with places, links or phone numbers is flagged", tone({ name: "Maple Bikes | Best Repair" }, "name") === "fix" && tone({ name: "Bike Repair in Austin" }, "name") === "fix" && tone({ name: "Maple Bikes 555-0100" }, "name") === "fix" && tone({ name: "Austin Bikes" }, "name") === "good");
check("links, prices and offers in the description are flagged, normal words are not", ["See maplebikes.com", "Only $20", "20% off today", "Big sale now"].every((description) => tone({ description }, "description") === "fix") && tone({ description: "We care for bikes." }, "description") === "tip");
check("by appointment: no hours are needed, and existing ones get a tip", tone({ byAppointment: true, hours: [] }, "hours") === "good" && tone({ byAppointment: true }, "hours") === "tip" && tone({ hours: [] }, "hours") === "fix");
check("customers who visit need the full address; a traveling business needs an area", tone({ postal: "" }, "place") === "fix" && tone({ customersVisit: false }, "place") === "fix" && tone({ customersVisit: false, serviceArea: "Austin" }, "place") === "good");
const travel = facts.copyBlocks({ ...full, customersVisit: false, serviceArea: "Austin", byAppointment: true });
check("a traveling business is never told to paste its street address, or hours it does not keep", !JSON.stringify(travel).includes("1 Main St") && travel.some((block) => block.key === "area") && !travel.some((block) => block.key === "hours"));

// ---- the website builder's half
const site = businessFactsForSite({ ...facts.factsToRow({ ...full, customersVisit: false }) });
check("no confirmed details changes nothing on a website", [null, undefined, {}, { name: "" }, 5].every((row) => Object.keys(businessFactsForSite(row)).length === 0));
check("a traveling business's street address never reaches the website files", !JSON.stringify(site).includes("1 Main St") && !JSON.stringify(site).includes("78701") && site.local.address.city === "Austin");
const shop = businessFactsForSite(facts.factsToRow(full));
check("a shop's details become the data search engines read", (() => { const data = localBusinessData({ name: full.name, ...shop.local, url: shop.local.website }); return data.address.streetAddress === "1 Main St" && data.openingHoursSpecification.length === 1 && shop.phone === full.phone; })());

// ---- the Google connection: words and answers
check("the page and the function agree on the version of both texts", profile.connectConsentVersion === core.CONSENT_VERSION && profile.autopilotConsentVersion === core.AUTOPILOT_VERSION);
check("the client is told what will be changed, that it is free, that they can leave, and is promised nothing", ["opening hours", "phone number", "website", "description", "when I press Send"].every((words) => profile.connectConsent.includes(words)) && /free/.test(profile.connectFacts[0]) && /disconnect here at any time/.test(profile.connectFacts[1]) && /Nobody can promise/.test(profile.connectFacts[2]) && profile.thirdPartyNoticeUrl === "https://support.google.com/business/answer/7353941");
const coreText = read("docs/drafts/functions/google-business/core.ts") + read("docs/drafts/functions/google-business/google.ts");
const returned = new Set([...coreText.matchAll(/(?:no|new Stop)\("(\w+)"\)|return "(\w+)"/g)].map((m) => m[1] ?? m[2]).filter((reason) => reason !== "request_invalid" && reason.length > 0));
const generic = profile.reasonText("no-such-reason");
check("every reason the function can give has its own plain sentence", returned.size > 12 && [...returned].every((reason) => profile.reasonText(reason) !== generic), [...returned].filter((reason) => profile.reasonText(reason) === generic).join());
check("only an answer that looks like Google's is read from the address", profile.readReturn(`?code=abc&state=${"ab".repeat(32)}`)?.code === "abc" && profile.readReturn(`?error=access_denied&state=${"ab".repeat(32)}`)?.code === "" && ["", "?code=abc", "?code=abc&state=x", `?state=${"ab".repeat(32)}`].every((search) => profile.readReturn(search) === null));
check("the client is only ever sent to Google's own sign-in page", profile.isGoogleSignIn("https://accounts.google.com/o/oauth2/v2/auth?x") && !["https://accounts.google.com.evil.example/", "http://accounts.google.com/", null].some(profile.isGoogleSignIn));
check("odd answers from the function never crash the card", [null, 5, [], {}].every((value) => profile.readStatus(value).connected === false && profile.readCompare(value).rows.length === 0 && profile.readLocations(value).length === 0 && profile.answerReason(value) === "broken"));

// ---- off by default
const route = read("src/pages/ClientGoogleRoute.tsx"); const page = read("src/pages/ClientGoogle.tsx"); const card = read("src/components/GoogleConnect.tsx");
check("both switches are off", /businessFactsApi: BusinessFactsApi \| null = null;/.test(read("src/lib/businessFactsConfig.ts")) && /googleProfileApi: GoogleProfileApi \| null = null;/.test(read("src/lib/googleProfileConfig.ts")));
check("while off, the page says so and nothing links to it", /data-testid="google-unavailable"/.test(page) && !/client\/google/.test(read("src/lib/quickLinks.ts") + read("src/pages/ClientPortal.tsx") + read("src/pages/ClientReviews.tsx")));
check("the one-time code is taken out of the address bar at once, and signed-out visitors go to the login page", /if \(returned\) window\.history\.replaceState\(null, "", window\.location\.pathname\);/.test(route) && /window\.location\.replace\("\/portal\/login"\)/.test(route));
check("the page and card call nothing themselves and use no raw HTML", !/fetch\(|\.rpc\(|functions\.invoke|dangerouslySetInnerHTML/.test(page + card + read("src/lib/businessFacts.ts") + read("src/lib/googleProfile.ts")));
check("connecting needs the box ticked first", /disabled=\{!agreed \|\| Boolean\(busy\)\}/.test(card));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll Google page checks passed (offline).");
process.exit(failures ? 1 : 0);
