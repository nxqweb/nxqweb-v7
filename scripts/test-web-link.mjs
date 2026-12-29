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
const work = (more) => ({ id: "w", company: "Steel", mine: false, seen_by: "job", name: "Rebar", people: 6, starts_on: null, ends_on: null, status: "planned", waits_for: null, after_id: null, due_id: null, version: 1, ...more });
const date = (more) => ({ id: "d", company: "Run", mine: false, seen_by: "job", name: "Inspection", due_on: today, done_on: null, after_id: null, version: 1, ...more });
const job = (side, more = {}) => ({ job: { id: "j", name: "Garage", place: null, starts_on: null, ends_on: null, status: "running", version: 1 }, seat: { id: "s", side, company_id: "c", lead: true }, companies: [{ id: "s1", name: "Run", side: "runner", mine: side === "runner" }, { id: "s2", name: "City", side: "viewer", mine: false }], materials: [], work: [], deadlines: [], late: [], ...more });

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

// What a late thing holds up. Concrete on Friday, the pour on Friday and Saturday, columns on Monday, inspection on Tuesday, handover in June.
const news = (item_id, more) => ({ kind: "material", item_id, mine: false, was: { promised_for: "2027-03-12", arrives_at: null }, day_open: false, why: null, said_at: "2027-03-10T10:00:00+00:00", company: "Truck", for_us: true, got: false, got_by: [], ...more });
const site = (promised, more = {}) => job("runner", { materials: [material({ id: "c", needed_by: "2027-03-12", promised_for: promised, status: "ordered" })],
  work: [work({ id: "p", name: "Pour", company: "Pour", starts_on: "2027-03-12", ends_on: "2027-03-13", waits_for: "c" }), work({ id: "k", name: "Columns", mine: true, starts_on: "2027-03-15", ends_on: "2027-03-15", after_id: "p", due_id: "i" }), work({ id: "z", name: "Free", starts_on: "2027-03-12" })],
  deadlines: [date({ id: "i", name: "Inspection", due_on: "2027-03-16" }), date({ id: "h", name: "Handover", due_on: "2027-06-01", after_id: "i" })], ...more });
const says = (j, kind, id) => w.lateChain(j, now).held(kind, id).map(w.heldWords);
same("on time holds up nothing", [says(site("2027-03-12"), "material", "c"), w.lateChain(site("2027-03-12"), now).because("k")], [[], null]);
same("one day is swallowed by the Sunday", says(site("2027-03-13"), "material", "c"), ["Pour (Pour): starts 1 day later"]);
same("four days go through to the inspection, not to the handover", says(site("2027-03-16"), "material", "c"), ["Pour (Pour): starts 4 days later", "Columns (your company): starts 3 days later", "Inspection (Run): 2 days past its date"]);
same("and each of them says why", ["p", "k", "i", "h"].map((id) => { const b = w.lateChain(site("2027-03-16"), now).because(id); return b && `${b.days} ${b.cause}`; }), ["4 Concrete", "3 Concrete", "2 Concrete", null]);
same("nobody knows the new day: near things may wait, the handover in June stays quiet", says(site("2027-03-12", { late: [news("c", { day_open: true })] }), "material", "c"), ["Pour (Pour): may have to wait", "Columns (your company): may have to wait", "Inspection (Run): may move"]);
same("a promise that passed counts from today", says(site("2027-03-08", { work: [work({ id: "p", name: "Pour", company: "Pour", starts_on: "2027-03-09", waits_for: "c" })] }), "material", "c"), ["Pour (Pour): starts 1 day later"]);
same("work that is done or already going", [says(site("2027-03-16", { work: [work({ id: "p", status: "done", starts_on: "2027-03-12", waits_for: "c" })] }), "material", "c"), says(site("2027-03-16", { work: [work({ id: "p", name: "Pour", company: "Pour", status: "here", starts_on: "2027-03-12", waits_for: "c" })] }), "material", "c")], [[], ["Pour (Pour): may have to wait"]]);
{ const other = site("2027-03-16"); other.work[0].waits_for = null; other.materials[0].holds_up = "p"; same("said from the other side it is the same", says(other, "material", "c").length, 3); }
same("a crew that takes longer", says(site("2027-03-12", { work: [work({ id: "p", starts_on: "2027-03-12", ends_on: "2027-03-16", }), work({ id: "k", name: "Columns", mine: true, starts_on: "2027-03-15", after_id: "p" })], late: [news("p", { kind: "work", was: { starts_on: "2027-03-12", ends_on: "2027-03-13" } })] }), "work", "p"), ["Columns (your company): starts 2 days later"]);
same("two crews planned side by side are no delay", says(site("2027-03-12", { work: [work({ id: "p", starts_on: "2027-03-12", ends_on: "2027-03-20" }), work({ id: "k", starts_on: "2027-03-15", after_id: "p" })] }), "work", "p"), []);
same("a crew that should be done", [w.workTone(work({ starts_on: "2027-03-05", ends_on: "2027-03-08" }), today).why, says(site("2027-03-12", { work: [work({ id: "p", starts_on: "2027-03-05", ends_on: "2027-03-08" }), work({ id: "k", name: "Columns", mine: true, starts_on: "2027-03-09", after_id: "p" })] }), "work", "p")], ["Was planned until Mar 8 and is not done", ["Columns (your company): starts 2 days later"]]);
same("the tone of work", [w.workTone(work({ starts_on: "2027-03-09", ends_on: "2027-03-12" }), today).tone, w.workTone(work({ status: "here", starts_on: "2027-03-09", ends_on: "2027-03-12" }), today).tone, w.workTone(work({ status: "done", ends_on: "2027-03-01" }), today).tone, w.workTone(work({}), today, news("w", { day_open: true })).told], ["risk", "fine", "done", true]);
{ const round = site("2027-03-16"); round.deadlines[0].after_id = "h"; round.work[0].after_id = "k"; check("lines that wait for each other never hang the page", says(round, "material", "c").length >= 3); }
{ const t2 = w.jobToday(site("2027-03-16"), now); same("the start of the job shows it", [t2.worries[0].id, t2.worries[0].holds.length], ["c", 3]); }
{ const big = job("runner", { materials: Array.from({ length: 3000 }, (_, n) => material({ id: `m${n}`, promised_for: "2027-04-01", holds_up: "w0" })), work: Array.from({ length: 1000 }, (_, n) => work({ id: `w${n}`, starts_on: w.addDays("2027-03-12", n % 40), ends_on: w.addDays("2027-03-12", n % 40), after_id: n ? `w${n - 1}` : null })) }); const from = performance.now(); w.jobToday(big, now); const took = performance.now() - from; check("the biggest job does not freeze a phone", took < 3000, `${Math.round(took)} ms`); }

// "Running late"
const ordered = material({ promised_for: "2027-03-12", status: "ordered" }), truck = material({ promised_for: "2027-03-10", status: "on_the_way", arrives_at: new Date(2027, 2, 10, 13, 0).toISOString() });
same("quick answers", [w.lateStart("material", ordered, now, { days: 2 }), w.lateStart("material", truck, now, { minutes: 30 }), w.lateStart("deadline", date({ due_on: "2027-03-01" }), now, { days: 1 }), w.lateStart("work", work({ starts_on: "2027-03-12", ends_on: "2027-03-14" }), now, { days: 3 }), w.lateStart("work", work({ status: "here", starts_on: "2027-03-08", ends_on: "2027-03-12" }), now, { days: 1 }), w.lateStart("material", material({}), now, { days: 1 })],
  [{ promised_for: "2027-03-14" }, { arrives_at: "2027-03-10T14:30" }, { due_on: "2027-03-11" }, { starts_on: "2027-03-15", ends_on: "2027-03-17" }, { ends_on: "2027-03-13" }, { promised_for: "2027-03-11" }]);
same("what goes out", [w.lateDetails(ordered, { promised_for: "2027-03-14" }, now), w.lateDetails(ordered, {}, now), w.lateDetails(truck, { arrives_at: "2027-03-10T15:00" }, now)], [{ details: { promised_for: "2027-03-14" } }, { details: {} }, { details: { arrives_at: new Date(2027, 2, 10, 15, 0).toISOString(), arrives_guess: false } }]);
same("what is not late", [w.lateDetails(ordered, { promised_for: "2027-03-12" }, now), w.lateDetails(material({ promised_for: "2027-03-01" }), { promised_for: "2027-03-05" }, now), w.lateDetails(truck, { arrives_at: "2027-03-10T13:30" }, now), w.lateDetails(work({ starts_on: "2027-03-12", ends_on: "2027-03-14" }), { starts_on: "2027-03-15", ends_on: "" }, now), w.lateDetails(work({ starts_on: "2027-03-12", ends_on: "2027-03-14" }), { starts_on: "2027-03-18", ends_on: "2027-03-15" }, now)].map((x) => x.problem), ["This is not later than before. Pick a later day.", "This day is over already. Pick a later one.", "This time is over already. Pick a later one.", "Pick every day, or say that you don't know yet.", "The last day is before the first day."]);
{ const plan = site("2027-03-12"); same("what it would do, before anybody is told", [w.ifLate(plan, "material", plan.materials[0], { promised_for: "2027-03-16" }, now).length, w.ifLate(plan, "material", plan.materials[0], {}, now)[0].days, w.ifLate(plan, "work", plan.work[0], { starts_on: "2027-03-15", ends_on: "2027-03-16" }, now).map(w.heldWords), plan.late.length], [3, null, ["Columns (your company): starts 2 days later", "Inspection (Run): 1 day past its date"], 0]); }
const told = (more, side = "runner") => { const j = site("2027-03-16"); j.seat.side = side; const n = w.lateWords(j, news("c", more), now); return `${n.title}. ${n.when}`; };
same("the message in words", [told({}), told({ mine: true }), told({ company: null }, "partner"), told({ day_open: true })], ["Truck says: Concrete is running late. Now Mar 16, was Friday.".replace("Mar 16", w.dayWords("2027-03-16", today)), "You say: Concrete is running late. Now Tuesday, was Friday.", "A supplier says: Concrete is running late. Now Tuesday, was Friday.", "Truck says: Concrete is running late. The new day is not known yet. It was planned for Friday."]);
same("messages at the top", [["runner", {}], ["runner", { got: true }], ["runner", { mine: true }], ["partner", { for_us: false }], ["viewer", { for_us: false }]].map(([side, more]) => w.unreadLate(job(side, { late: [news("c", more)] })).length), [1, 0, 0, 0, 1]);
check("something nobody has a day for is not arriving today", w.jobToday(job("runner", { materials: [material({ id: "c", promised_for: today, status: "ordered" })], late: [news("c", { day_open: true })] }), now).arriving.length === 0);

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
const keys = (kind) => sql.match(new RegExp(kind === "bring" ? "when bringer then array\\[([^\\]]+)\\]" : kind === "deadline" ? "'due_id'\\] else array\\[([^\\]]+)\\] end;" : `when k = '${kind}' then array\\[([^\\]]+)\\]`))[1].match(/\w+/g);
for (const kind of ["material", "work", "deadline"]) { const allowed = [...keys(kind), "seen_by"]; const asked = w.lineFields(kind, full, null).map((f) => f.key); check(`the ${kind} form asks for nothing the database refuses`, asked.every((k) => allowed.includes(k)), asked.filter((k) => !allowed.includes(k)).join()); }
{ const asked = w.lineFields("material", job("supplier"), { id: "m", mine: false, bring: true }).map((f) => f.key); check("nor does the supplier's form", asked.length > 3 && asked.every((k) => keys("bring").includes(k)), asked.join()); }
check("only the owner of a line picks who sees it", !w.lineFields("work", full, work({})).some((f) => f.key === "seen_by")); same("a runner has nobody above it", [w.seenByChoices("runner", "Run").length, w.seenByChoices("partner", "Run").length], [2, 3]); check("a company that looks only cannot be picked as the one who brings it", !fields.find((f) => f.key === "supplier_id").options.some((o) => o.label === "City"));
const list = (table, column) => sql.slice(sql.indexOf(`create table if not exists public.${table} (`)).match(new RegExp(`${column} text[^\\n]*?in \\(([^)]+)\\)`))[1].match(/\w+/g);
same("the words fit the database", [Object.keys(w.materialWords), Object.keys(w.workWords), Object.keys(w.jobWords), Object.keys(w.sideWords)], [list("link_materials", "status"), list("link_work", "status"), list("link_jobs", "status"), list("link_seats", "side")]);

// The record
const event = (more) => ({ id: 1, at: left, company: "Pour", person: "Pat", mine: false, kind: "material", item_id: "m", what: "changed", name: "Concrete", changes: [], ...more });
same("a change in words", w.eventWords(event({ changes: [{ field: "status", from: "ordered", to: "on_the_way" }, { field: "needed_by", from: null, to: today }, { field: "supplier_id" }, { field: "arrives_guess", from: false, to: true }, { field: "seen_by", from: "own", to: "job" }, { field: "spot", from: "Gate 1", to: null }] }), today), { title: "Pour changed Concrete", lines: ["Where it stands: On the way, was Ordered", "When it is needed: today", "Who brings it changed", "Who may see it changed", "Where on site: nothing, was Gate 1"] });
same("late in the record, without the name of somebody else's supplier", w.eventWords(event({ company: null, person: null, what: "late", changes: [{ field: "promised_for", from: "2027-03-11", to: "2027-03-12" }, { field: "why", to: "Flat tire" }, { field: "day_open", to: true }] }), today), { title: "A supplier says that Concrete is running late", lines: ["The promised day: Friday, was tomorrow", "Why: Flat tire", "The new day is not known yet"] });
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
check("a broken answer is no empty job", !(await a.createLinkApi(client({ data: { job: {} }, error: null })).job("j")).ok && a.readJob({ job: {}, seat: {}, companies: [], materials: [], work: [], deadlines: [], late: [] }) !== null); check("no connection is an answer too", (await a.createLinkApi({ rpc: async () => { throw new Error("offline"); } }).jobs()).message.startsWith("This could not be loaded"));
check("the code of an invitation stays behind the #", a.linkInviteAddress("https://x.example", "abc") === "https://x.example/link/join#invite=abc");

// The switch, and promises nobody made
check("the switch is off while the database part is only a draft", moved ? true : webLinkOn === false); check("off means no page", webLinkOn || !isLinkPath("/link/job/1")); check("App.tsx asks the switch", /if \(isLinkPath\(path\)\) return <WebLink \/>;/.test(read("src/App.tsx")));
const pages = ["src/pages/WebLink.tsx", "src/lib/webLink.ts", ...fs.readdirSync("src/components/weblink").map((f) => `src/components/weblink/${f}`)].map(read).join("\n");
check("no word about government approval, no price, no tracking", !/government|fedramp|certified|\$\d|per month|\bGPS\b|geolocation/i.test(pages)); check("nothing outside the switch links to it", !["src/pages/PublicHome.tsx", "src/lib/portalTabs.ts", "src/lib/quickLinks.ts", "src/lib/publicPages.ts"].some((f) => /["']\/link\b/.test(read(f))));
if (failures) { console.error(`${failures} of ${count} Web Link checks FAILED`); process.exit(1); }
console.log(`\nAll ${count} Web Link checks passed (offline).`);
