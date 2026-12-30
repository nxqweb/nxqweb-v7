// Offline test: the page that explains Web Link (/web-link, words in src/lib/aboutWebLink.ts) says only what Web Link does today. Every line names the place in the code that does it, and both small examples say the same as a real job would.
import fs from "node:fs";
import { infoPages } from "../src/lib/legalContent.ts";
import * as words from "../src/lib/aboutWebLink.ts";
import { webLinkOn } from "../src/lib/webLinkConfig.ts";
import { publicPages } from "../src/lib/publicPages.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed += 1; };
const read = (file) => fs.readFileSync(file, "utf8");
const has = (file, ...parts) => { const text = read(file); return parts.every((part) => text.includes(part)); };
const moved = fs.readdirSync("supabase/migrations").find((name) => /_web_link\.sql$/.test(name)), sql = read(moved ? `supabase/migrations/${moved}` : "docs/drafts/migrations/92_web_link.sql");
const inDb = (...parts) => parts.every((part) => sql.includes(part));
const part = (name) => `src/components/weblink/${name}.tsx`, screens = fs.readdirSync("src/components/weblink").map((file) => read(`src/components/weblink/${file}`)).join("\n");

const proof = {
  materials: () => has("src/lib/webLink.ts", 'label: "How much"', 'label: "Needed on site by"', 'label: "Who brings it"', 'label: "Miles to the site"', "export function guessArrival"),
  late: () => inDb("function public.link_say_late(") && has(part("LinkLate"), "HoldsUp") && has("src/lib/webLink.ts", "export function lateChain"),
  crews: () => has("src/lib/webLink.ts", "export function lookAhead(job: LinkJob, now: Date, weeks = 3)", 'label: "How many people"') && inDb("'contact_name', s.contact_name, 'contact_phone', s.contact_phone"),
  sign: () => inDb("function public.link_sign(", "function public.link_answer_delivery(", "'signed_name', d.signed_name", "'short', d.short, 'damaged', d.damaged"),
  changes: () => inDb("function public.link_answer(") && has("src/lib/webLinkAsks.ts", 'label: "Agreed by both"'),
  fixes: () => inDb("function public.link_fix_say(") && has("src/lib/webLinkFixes.ts", 'if (f.mine && !own && f.status === "fixed") steps.push("checked");'),
  log: () => inDb("function public.link_save_day(", "or (x.signed_at is not null and") && has("src/lib/webLinkDays.ts", "skyWords", "held_up"),
  numbers: () => has(part("LinkNumbers"), "Who delivers as promised", "Dates that moved", "Hours lost, week by week") && has(part("LinkWeekPage"), "window.print()", "Somebody else"),
  login: () => has(part("LinkDoor"), "A login costs nothing, and no website is needed.") && has(part("LinkJobs"), "Joining a job you are invited to is free."),
  plan: () => inDb("jobs_allowed integer not null default 0", "function public.owner_answer_link("),
  invite: () => inDb("function public.link_invite_company(") && has("src/components/weblink/linkParts.tsx", "The link somebody sends by hand."),
  track: () => has("src/lib/webLink.ts", "(estimate)") && !/geolocation|\bGPS\b/i.test(screens),
  messages: () => sql.split("insert into public.notification_deliveries").length === 2 && inDb("function public.nxq_link_tell_owner(") && has(part("LinkToday"), "Look at this first"),
  files: () => !/type="file"|storage\.from/.test(screens) && !/storage_path|bucket/.test(sql),
  contract: () => JSON.stringify(infoPages.terms).includes("don't replace an accident report") || !webLinkOn,
  limits: () => has("src/lib/legalContent.ts", "Do not put classified, export-controlled or otherwise protected government information into Web Link.", "nothing about anybody's health"),
};
const lines = [...words.parts, ...words.steps, ...words.straight];
for (const line of lines) check(`"${line.title}" has its proof in Web Link`, Boolean(proof[line.key]?.()));
check("no proof is left over from a line that is gone", Object.keys(proof).every((key) => lines.some((line) => line.key === key)));

// The two examples.
const today = "2027-03-08";
check("on time nothing waits", words.lateExample(0, today).length === 0);
const said = words.lateExample(1, today), more = words.lateExample(3, today);
check("one day late: the pour moves, the steel crew has a free day in between, the inspection stands", JSON.stringify(said) === JSON.stringify(["Pour the slab (Concrete crew): starts 1 day later"]), JSON.stringify(said));
check("three days late: it reaches the inspection", JSON.stringify(more) === JSON.stringify(["Pour the slab (Concrete crew): starts 3 days later", "Set the columns (Steel crew): starts 2 days later", "Inspection: 1 day past its date"]), JSON.stringify(more));
// The rule of the database, read from its own words, asked for every line and everybody who looks.
const rule = sql.slice(sql.indexOf("function public.nxq_link_sees("), sql.indexOf("$$;", sql.indexOf("function public.nxq_link_sees(")));
check("the wall still reads the way this test knows it", ["when 'runner' then item_company = seat.company_id or item_seen_by in ('job', 'runner')", "when 'partner' then item_company = seat.company_id or item_seen_by = 'job' or item_supplier = seat.id", "when 'supplier' then item_kind = 'material' and item_supplier = seat.id", "when 'viewer' then item_kind = 'deadline' and item_seen_by = 'job'"].every((text) => rule.includes(text)));
const real = { material: ["material", "job", true], work: ["work", "job"], deadline: ["deadline", "job"], runner: ["work", "runner"], own: ["material", "own"] };
const sees = (side, [kind, seenBy, brings]) => (side === "runner" ? ["job", "runner"].includes(seenBy) : side === "partner" ? seenBy === "job" : side === "supplier" ? kind === "material" && brings === true : kind === "deadline" && seenBy === "job");
for (const line of words.exampleLines) check(`who sees "${line.text}" is what the database says`, Boolean(real[line.key]) && words.lookers.every(({ side }) => line.sees.includes(side) === sees(side, real[line.key])));

const all = JSON.stringify(words) + read("src/pages/PublicWebLink.tsx");
const loud = /\$\d|%|\bbest\b|cheapest|guarantee|award|certified|approved|fedramp|federal|agency|military|number one|leading|trusted by|\bunlimited\b|24\/7|Procore|Buildertrend|JobTread|Fieldwire|OpenAI|per month|a month/i;
check("no price, no big words, no other company, nothing about being approved", !loud.test(all), loud.exec(all)?.[0]);
check("the government is named once, for what must not go in", (all.match(/government/gi) ?? []).length === 1 && words.straight.find((line) => line.key === "limits").body.includes("government"));
check("PLANTED BUG caught: a hint that it is approved", loud.test(`${all} Approved for public work`));
check("the page says when it is not the right thing", words.notForYou.length >= 3);

// Off together with Web Link, and found once it is on.
const app = read("src/App.tsx");
check("no page while Web Link is off", app.includes('if (webLinkOn && path === "/web-link") return <PublicWebLink />;') && publicPages.some((page) => page.path === "/web-link") === webLinkOn);
check("people find it once it is on: the home page, the bottom of the public pages, the login of Web Link", ["src/pages/PublicHome.tsx", "src/components/PublicFooterLinks.tsx"].every((file) => /\{webLinkOn \? <.*href="\/web-link"/.test(read(file))) && has(part("LinkDoor"), 'href="/web-link"'));
check("the address of the page is not taken for a job page", !/^\/link(\/|$)/.test("/web-link"));
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks of the Web Link page passed (offline).");
process.exit(failed ? 1 : 0);
