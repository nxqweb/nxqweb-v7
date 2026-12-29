// Terium Web Link, the part that thinks (src/lib/webLink.ts) and its way to the database (src/lib/webLinkApi.ts), without a network. Who may SEE what is tested in docs/drafts/migrations/92_web_link.test.sql.
process.env.TZ = "America/Los_Angeles";
import fs from "node:fs";
const w = await import("../src/lib/webLink.ts"); const a = await import("../src/lib/webLinkApi.ts"); const { webLinkOn, isLinkPath } = await import("../src/lib/webLinkConfig.ts");
let failures = 0, count = 0;
const check = (name, ok, detail = "") => { count += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failures += 1; };
const same = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)}`);
const read = (file) => fs.readFileSync(file, "utf8");
const draft = "docs/drafts/migrations/92_web_link.sql", moved = fs.readdirSync("supabase/migrations").find((name) => /_web_link\.sql$/.test(name));
const sql = read(moved ? `supabase/migrations/${moved}` : draft);

const now = new Date(2027, 2, 10, 14, 0); const today = "2027-03-10"; // a Wednesday; the clocks change on Sunday 2027-03-14
const material = (more) => ({ id: "m", company: "Pour", mine: false, bring: false, name: "Concrete", amount: null, needed_by: null, promised_for: null, status: "needed", left_from: null, left_at: null, miles: null, arrives_at: null, arrives_guess: false, spot: null, version: 1, seen_by: "job", supplier_id: null, holds_up: null, ...more });
const work = (more) => ({ id: "w", company: "Steel", mine: false, seen_by: "job", name: "Rebar", people: 6, starts_on: null, ends_on: null, status: "planned", waits_for: null, version: 1, ...more });
const date = (more) => ({ id: "d", company: "Run", mine: false, seen_by: "job", name: "Inspection", due_on: today, done_on: null, after_id: null, version: 1, ...more });
const job = (side, more = {}) => ({ job: { id: "j", name: "Garage", place: null, starts_on: null, ends_on: null, status: "running", version: 1 }, seat: { id: "s", side, company_id: "c", lead: true }, companies: [{ id: "s1", name: "Run", side: "runner", mine: side === "runner" }, { id: "s2", name: "City", side: "viewer", mine: false }], materials: [], work: [], deadlines: [], ...more });

// Days
same("a day later across the clock change", [w.addDays("2027-03-13", 1), w.addDays("2027-03-14", 1), w.daysBetween("2027-03-13", "2027-03-15"), w.daysBetween("2027-11-06", "2027-11-08")], ["2027-03-14", "2027-03-15", 2, 2]);
same("days in words", ["2027-03-10", "2027-03-11", "2027-03-09", "2027-03-15", "2027-03-17", "2028-01-02"].map((d) => w.dayWords(d, today)), ["today", "tomorrow", "yesterday", "Monday", "Mar 17", "Jan 2, 2028"]);
check("late in the evening it is still the same day", w.dayOf(new Date(2027, 2, 10, 23, 59)) === today);
same("spans", [w.spanWords(today, "2027-03-12", today), w.spanWords(today, today, today), w.spanWords(null, "2027-03-11", today), w.spanWords(null, null, today)], ["today to Friday", "today", "until tomorrow", ""]);

// On the road
const left = new Date(2027, 2, 10, 13, 0).toISOString();
same("town, highway, far", [10, 80, 300].map((miles) => (new Date(w.guessArrival(left, miles)).getTime() - new Date(left).getTime()) / 60000), [25, 120, 360]);
same("nothing to work with", [w.guessArrival("soon", 5), w.guessArrival(left, -1), w.guessArrival(left, Number.NaN)], [null, null, null]);
check("an estimate is called one", w.arrivalWords({ arrives_at: w.guessArrival(left, 80), arrives_guess: true }, today) === "about 3:00 PM today (estimate)"); check("a typed time is not", w.arrivalWords({ arrives_at: new Date(2027, 2, 11, 8, 0).toISOString(), arrives_guess: false }, today) === "8:00 AM, tomorrow");

// Late, and late before it is late
const tone = (more) => { const t = w.materialTone(material(more), now); return `${t.tone}: ${t.why}`; };
same("needed yesterday", tone({ needed_by: "2027-03-09", status: "ordered" }), "late: Needed yesterday and not here yet");
same("promised after it is needed", tone({ needed_by: "2027-03-20", promised_for: "2027-03-23", status: "ordered" }), "risk: Comes 3 days after it is needed");
same("the road says later than the promise did", tone({ needed_by: today, promised_for: today, status: "on_the_way", arrives_at: new Date(2027, 2, 11, 9, 0).toISOString() }), "risk: Comes 1 day after it is needed");
same("should have been here", tone({ status: "on_the_way", arrives_at: new Date(2027, 2, 10, 13, 0).toISOString() }), "risk: Should have been here at 1:00 PM"); same("ten minutes are nothing", tone({ status: "on_the_way", arrives_at: new Date(2027, 2, 10, 13, 50).toISOString() }), "fine: ");
same("a promise that passed", tone({ promised_for: "2027-03-09", status: "making" }), "risk: Promised for yesterday and not on the way yet"); same("needed soon, not ordered", tone({ needed_by: "2027-03-13" }), "risk: Needed Saturday and not ordered yet");
same("nothing to say", [tone({}), tone({ needed_by: "2027-03-14" }), tone({ needed_by: "2027-03-01", status: "on_site" }), tone({ needed_by: "2027-03-01", status: "used" })], ["fine: ", "fine: ", "done: ", "done: "]);
same("dates", ["2027-03-09", today, "2027-03-12", "2027-03-13"].map((due_on) => w.deadlineTone({ due_on, done_on: null }, today)), ["late", "risk", "risk", "fine"]); check("a done date is never late", w.deadlineTone({ due_on: "2020-01-01", done_on: today }, today) === "done");

// The start of a job
const full = job("runner", { companies: [...job("runner").companies, { id: "s3", name: "New", side: "partner", mine: false, status: "invited" }],
  materials: [material({ id: "m1", needed_by: "2027-03-09" }), material({ id: "m2", name: "Boards", status: "on_the_way", arrives_at: new Date(2027, 2, 10, 16, 0).toISOString() }), material({ id: "m3", name: "Nails", status: "ordered", promised_for: today }), material({ id: "m4", status: "on_site", promised_for: today })],
  work: [work({ id: "w1", starts_on: "2027-03-09", ends_on: "2027-03-12", status: "waiting", waits_for: "m1" }), work({ id: "w2", people: 3, starts_on: today, status: "done" }), work({ id: "w3", people: 2, starts_on: today })],
  deadlines: [date({ id: "d1", due_on: "2027-03-20" }), date({ id: "d2", due_on: "2027-03-15" }), date({ id: "d3", due_on: "2027-03-01" }), date({ id: "d4", due_on: "2027-03-11", done_on: today })] });
const t = w.jobToday(full, now);
same("today in numbers", [t.arriving.map((m) => m.id), t.moving, t.late, t.people, t.unanswered, t.next.id], [["m2", "m3"], 1, 2, 8, 1, "d2"]);
same("late things first, then what waits", t.worries.map((x) => x.key), ["mm1", "dd3", "ww1"]); check("it says what the crew waits for", t.worries[2].why === "Steel waits for Concrete");
same("an empty job", (({ worries, next, arriving, people }) => [worries, next, arriving, people])(w.jobToday(job("partner"), now)), [[], null, [], 0]);

// Three weeks ahead
const weeks = w.lookAhead(full, now); same("three weeks from Monday", [weeks.length, weeks.every((x) => x.length === 7), weeks[0][0].day, weeks[2][6].day], [3, true, "2027-03-08", "2027-03-28"]);
same("the day of today", [weeks[0][2].people, weeks[0][2].items.map((i) => i.text)], [8, ["Arrives: Boards", "Arrives: Nails", "Rebar"]]); same("dates and the end of a crew", [weeks[1][0].items.map((i) => i.key), weeks[0][4].items.map((i) => i.text)], [["dd2"], ["Ends: Rebar"]]); check("on a Sunday the week is the one that ends", w.lookAhead(full, new Date(2027, 2, 14, 9, 0))[0][0].day === "2027-03-08");

// Buttons that would be refused are not there
same("who may change a line", [["runner", {}], ["partner", { mine: true }], ["partner", {}], ["partner", { bring: true }], ["supplier", { bring: true }], ["viewer", { bring: true }], ["viewer", { mine: true }]].map(([side, more]) => w.lineRight(side, { mine: false, ...more })), ["all", "all", "none", "bring", "bring", "none", "none"]);
same("the next step", ["needed", "ordered", "making", "on_the_way", "on_site", "used", "returned"].map((status) => w.nextStep(material({ status }), "all")?.to ?? null), ["ordered", "on_the_way", "on_the_way", "on_site", "used", null, null]);
same("a supplier never says it is here", ["on_the_way", "on_site"].map((status) => w.nextStep(material({ status }), "bring")), [null, null]); check("a company that only looks on has no step", w.nextStep(material({}), "none") === null);
same("tabs per side", ["runner", "supplier", "viewer"].map((side) => w.tabsFor(side).length), [5, 2, 2]);

// Forms send only what was changed, and only what the database takes
const fields = w.lineFields("material", full, null); const line = material({ mine: true, amount: "4", needed_by: today });
const form = (over) => ({ ...Object.fromEntries(fields.map((f) => [f.key, w.fieldValue(f, line)])), ...over });
same("nothing changed, nothing sent", w.changedFields(fields, line, form({})), {}); same("one change", w.changedFields(fields, line, form({ amount: " 5 " })), { amount: "5" }); same("emptied", w.changedFields(fields, line, form({ needed_by: "" })), { needed_by: null });
const road = w.changedFields(fields, line, form({ left_at: "2027-03-10T13:00", miles: "80" })); check("miles make an estimate", road.arrives_guess === true && road.arrives_at === w.guessArrival(left, 80), JSON.stringify(road));
const typed = { ...line, arrives_at: left, arrives_guess: false }; same("miles never replace a time somebody typed", Object.keys(w.changedFields(fields, typed, { ...form({ miles: "80", left_at: "2027-03-10T13:00" }), arrives_at: w.fieldValue({ key: "arrives_at", type: "time" }, typed) })).sort(), ["left_at", "miles"]);
check("a typed time is no estimate", w.changedFields(fields, line, form({ arrives_at: "2027-03-10T15:00" })).arrives_guess === false);
{ const news = { ...line, spot: "Gate 9", amount: "7", version: 2 }; const kept = w.keepTyped(fields, line, news, form({ amount: "5" })); same("news of somebody else comes into an open form and is never written over", [kept.spot, kept.amount, w.changedFields(fields, news, kept)], ["Gate 9", "5", { amount: "5" }]); }
same("problems in words", [w.formProblem(fields, form({ name: " " })), w.formProblem(fields, form({ miles: "far" })), w.formProblem(w.lineFields("work", full, null), { name: "x", starts_on: today, ends_on: "2027-03-01" }), w.formProblem(fields, form({}))], ['Fill in "What" first.', '"Miles to the site" needs to be a number.', "The last day is before the first day.", ""]);
const keys = (kind) => sql.match(new RegExp(kind === "bring" ? "when bringer then array\\[([^\\]]+)\\]" : kind === "deadline" ? "else array\\[([^\\]]+)\\] end;" : `when k = '${kind}' then array\\[([^\\]]+)\\]`))[1].match(/\w+/g);
for (const kind of ["material", "work", "deadline"]) { const allowed = [...keys(kind), "seen_by"]; const asked = w.lineFields(kind, full, null).map((f) => f.key); check(`the ${kind} form asks for nothing the database refuses`, asked.every((k) => allowed.includes(k)), asked.filter((k) => !allowed.includes(k)).join()); }
{ const asked = w.lineFields("material", job("supplier"), { id: "m", mine: false, bring: true }).map((f) => f.key); check("nor does the supplier's form", asked.length > 3 && asked.every((k) => keys("bring").includes(k)), asked.join()); }
check("only the owner of a line picks who sees it", !w.lineFields("work", full, work({})).some((f) => f.key === "seen_by")); same("a runner has nobody above it", [w.seenByChoices("runner", "Run").length, w.seenByChoices("partner", "Run").length], [2, 3]); check("a company that looks only cannot be picked as the one who brings it", !fields.find((f) => f.key === "supplier_id").options.some((o) => o.label === "City"));
const list = (table, column) => sql.slice(sql.indexOf(`create table if not exists public.${table} (`)).match(new RegExp(`${column} text[^\\n]*?in \\(([^)]+)\\)`))[1].match(/\w+/g);
same("the words fit the database", [Object.keys(w.materialWords), Object.keys(w.workWords), Object.keys(w.jobWords), Object.keys(w.sideWords)], [list("link_materials", "status"), list("link_work", "status"), list("link_jobs", "status"), list("link_seats", "side")]);

// The record
const event = (more) => ({ id: 1, at: left, company: "Pour", person: "Pat", mine: false, kind: "material", item_id: "m", what: "changed", name: "Concrete", changes: [], ...more });
same("a change in words", w.eventWords(event({ changes: [{ field: "status", from: "ordered", to: "on_the_way" }, { field: "needed_by", from: null, to: today }, { field: "supplier_id" }, { field: "arrives_guess", from: false, to: true }, { field: "seen_by", from: "own", to: "job" }, { field: "spot", from: "Gate 1", to: null }] }), today), { title: "Pour changed Concrete", lines: ["Where it stands: On the way, was Ordered", "When it is needed: today", "Who brings it changed", "Who may see it changed", "Where on site: nothing, was Gate 1"] });
same("coming and going", [w.eventWords(event({ what: "joined", name: "Steel", kind: "company" }), today).title, w.eventWords(event({ what: "invited", name: "Steel", kind: "company" }), today).title], ["Steel joined the job", "Pour invited Steel"]);

// Addresses
const id = "0b9a5c1e-1111-4222-8333-944455556666"; same("addresses", ["/link", "/link/", "/link/company", "/link/join", `/link/job/${id}`, `/link/job/${id}/schedule`, `/link/job/${id}/nonsense`, "/link/job/1", "/link/other"].map((p) => { const place = w.linkPlace(p); return place.tab ?? place.page; }), ["jobs", "jobs", "company", "join", "today", "schedule", "today", "jobs", "jobs"]); check("and back", w.linkPlace(w.jobHref(id, "materials")).tab === "materials");

// The way to the database
const calls = []; const client = (answer) => ({ rpc: async (name, args) => { calls.push([name, Object.keys(args ?? {})]); return typeof answer === "function" ? answer(name) : answer; } });
const api = a.createLinkApi(client({ data: null, error: null }));
for (const ask of Object.values(api)) await ask("a", "b", "c", "d", "e", "f");
for (const [name, args] of calls) { const head = sql.match(new RegExp(`create or replace function public\\.${name}\\(([^)]*)\\)`))?.[1]; check(`${name} is in the database part, with the same names`, head !== undefined && args.every((arg) => new RegExp(`(^|, )${arg} `).test(head)) && head.split(/, (?=\w+ \w+)/).filter(Boolean).every((part) => /default/.test(part) || args.includes(part.split(" ")[0])), `${name}(${head}) <- ${args}`); }
const refuse = (error) => a.createLinkApi(client({ data: null, error })).save("work", "j", null, {});
same("words of the database are shown, raw errors are not", [(await refuse({ code: "P0001", message: "Please check the name." })).message, (await refuse({ code: "42501", message: "Only a lead of your company can do this.", hint: "link_lead_only" })).message, (await refuse({ code: "42883", message: "function does not exist" })).message], ["Please check the name.", "Only a lead of your company can do this.", "That did not work right now. Nothing was changed. Please try again."]);
check("a broken answer is no empty job", !(await a.createLinkApi(client({ data: { job: {} }, error: null })).job("j")).ok && a.readJob({ job: {}, seat: {}, companies: [], materials: [], work: [], deadlines: [] }) !== null); check("no connection is an answer too", (await a.createLinkApi({ rpc: async () => { throw new Error("offline"); } }).jobs()).message.startsWith("This could not be loaded"));
check("the code of an invitation stays behind the #", a.linkInviteAddress("https://x.example", "abc") === "https://x.example/link/join#invite=abc");

// The switch, and promises nobody made
check("the switch is off while the database part is only a draft", moved ? true : webLinkOn === false); check("off means no page", webLinkOn || !isLinkPath("/link/job/1")); check("App.tsx asks the switch", /if \(isLinkPath\(path\)\) return <WebLink \/>;/.test(read("src/App.tsx")));
const pages = ["src/pages/WebLink.tsx", "src/lib/webLink.ts", ...fs.readdirSync("src/components/weblink").map((f) => `src/components/weblink/${f}`)].map(read).join("\n");
check("no word about government approval, no price, no tracking", !/government|fedramp|certified|\$\d|per month|\bGPS\b|geolocation/i.test(pages)); check("nothing outside the switch links to it", !["src/pages/PublicHome.tsx", "src/lib/portalTabs.ts", "src/lib/quickLinks.ts", "src/lib/publicPages.ts"].some((f) => /["']\/link\b/.test(read(f))));
if (failures) { console.error(`${failures} of ${count} Web Link checks FAILED`); process.exit(1); }
console.log(`\nAll ${count} Web Link checks passed (offline).`);
