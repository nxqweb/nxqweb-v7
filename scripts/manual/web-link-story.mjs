// One whole made-up job on Terium Web Link, from the first invitation to the handover and three weeks after it, in a real browser against the local back end (scripts/manual/README.md).
// Real days can't be waited for, so everything on record gets older instead (`later`). Draft 92 has to be in that database and switched on; the switch in the code stays off.
// Start: OUT=/tmp/story node scripts/manual/web-link-story.mjs (READ=1 also saves the words of every page)
import fs from "node:fs";
import { app, out, ok, sql, day as fromToday, person, settle, look, login, join, invite, text, add, play } from "./harness/web-link-people.mjs";

let now = 0; // which day of the story it is
const day = (n) => fromToday(n - now);
/** Days go by: every date and time on record moves back, also the ones inside the record of changes. */
async function later(to) {
  await sql(`select public.walk_older(${to - now})`); now = to;
}
await sql(`create or replace function public.walk_older(days integer) returns void language plpgsql as $walk$
declare c record; d text; r record; words text; sets text;
begin
  -- Far away first and then to the right day, so two pages of neighbouring days never meet.
  update public.link_days set day = day - 100000; update public.link_days set day = day + 100000 - days;
  for c in select table_name, string_agg(format(case when data_type = 'date' then '%1$I = %1$I - $1' else '%1$I = %1$I - make_interval(days => $1)' end, column_name), ', ') as sets
    from information_schema.columns where table_schema = 'public' and table_name like 'link\\_%' and data_type in ('date', 'timestamp with time zone') and not (table_name = 'link_days' and column_name = 'day') group by table_name loop
    execute format('update public.%I set %s where true', c.table_name, c.sets) using days;
  end loop;
  for c in select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name like 'link\\_%' and data_type = 'jsonb' loop
    for r in execute format('select ctid, %I::text as words from public.%I', c.column_name, c.table_name) loop
      words := r.words;
      for d in select distinct m[1] from regexp_matches(r.words, '(\\d{4}-\\d\\d-\\d\\d)', 'g') m order by 1 loop words := replace(words, d, (d::date - days)::text); end loop;
      if words <> r.words then execute format('update public.%I set %I = $1::jsonb where ctid = $2', c.table_name, c.column_name) using words, r.ctid; end if;
    end loop;
  end loop;
end $walk$`);
let pages = 0;
const read = async (page, name) => { const words = await text(page); if (process.env.READ && out) fs.writeFileSync(`${out}/${String(++pages).padStart(2, "0")}-day${now}-${page.who}-${name}.txt`, words); return words; };
/** What a page has to say, and what it must not say any more. */
const says = async (page, name, wants, never = []) => { const words = await read(page, name), low = words.toLowerCase(); const missing = wants.filter((w) => !low.includes(w.toLowerCase())), wrong = never.filter((w) => low.includes(w.toLowerCase())); ok(`day ${now}, ${page.who}, ${name}`, !missing.length && !wrong.length, `missing: ${missing.join(" | ") || "-"}; should not be there: ${wrong.join(" | ") || "-"}`); return words; };
const button = (page, name) => page.getByRole("button", { name });
const press = async (page, name) => { await page.getByRole("button", { name }).first().click(); await settle(page); };
const said = (page) => page.getByTestId("wl-said").waitFor();
const at = async (page, url, part = "") => { await page.goto(url + part); await settle(page); };

await play(async () => {
  // Day 0: the office plans. The job starts in a week.
  const rosa = await person("rosa"); await rosa.goto(`${app}/link`); await login(rosa, true); await rosa.getByTestId("wl-start").waitFor(); await rosa.locator("#wl-s-company").fill("Bridgeway Builders"); await rosa.locator("#wl-s-trade").fill("General contractor"); await rosa.locator("#wl-s-person").fill("Rosa"); await press(rosa, "Set it up");
  await sql("update public.link_companies set jobs_allowed = 1 where name = 'Bridgeway Builders'"); await rosa.reload(); await press(rosa, "Start a job");
  await rosa.locator("#wl-job-name").fill("Mill Road warehouse"); await rosa.locator("#wl-job-place").fill("12 Mill Road"); await rosa.locator("#wl-job-from").fill(day(7)); await rosa.locator("#wl-job-to").fill(day(45)); await press(rosa, "Start this job"); await rosa.getByTestId("wl-job").waitFor(); const job = rosa.url();
  await says(rosa, "new-job", ["Not started yet"], ["Running,"]);
  await at(rosa, job, "/schedule"); await add(rosa, "Add a date", { "What has to be done": "Slab inspection", "Due on": day(21) }, "Add this date"); await add(rosa, "Add a date", { "What has to be done": "Handover", "Due on": day(42), "Comes after": "Slab inspection" }, "Add this date");
  const pat = await person("pat"), sam = await person("sam", 390), toni = await person("toni", 390), dana = await person("dana", 390), casey = await person("casey");
  await at(rosa, job, "/companies");
  await join(pat, await invite(rosa, "Solid Pour Concrete", pat.email, "Partner", "Concrete"), () => pat.locator("#wl-s-person").fill("Pat"));
  await join(sam, await invite(rosa, "Northline Steel", sam.email, "Partner", "Rebar and steel"), () => sam.locator("#wl-s-person").fill("Sam"));
  await join(dana, await invite(rosa, "Mill Road Storage", dana.email, "Looks only", "Client"), () => dana.locator("#wl-s-person").fill("Dana"));
  await join(casey, await invite(rosa, "City inspection office", casey.email, "Looks only"), () => casey.locator("#wl-s-person").fill("Casey"));
  await at(pat, job, "/companies"); await join(toni, await invite(pat, "Ready Mix Supply", toni.email, ""), () => toni.locator("#wl-s-person").fill("Toni"));
  // Who does what, and what waits for what.
  await at(sam, job, "/materials"); await add(sam, "Add a material", { What: "Rebar mats", "How much": "60 mats", "Needed on site by": day(9), "Where it stands": "Ordered", "Promised for": day(8) }, "Add this material");
  await at(sam, job, "/companies"); await add(sam, "Add work", { "What gets done": "Tie the rebar", "How many people": "6", "First day on site": day(9), "Last day on site": day(14), "Waits for": "Rebar mats" }, "Add this work");
  await at(pat, job, "/materials"); await add(pat, "Add a material", { What: "Concrete for the slab", "How much": "80 cubic yards", "Needed on site by": day(16), "Who brings it": "Ready Mix Supply" }, "Add this material");
  await at(pat, job, "/companies"); await add(pat, "Add work", { "What gets done": "Pour the slab", "How many people": "9", "First day on site": day(16), "Last day on site": day(17), "Waits for": "Concrete for the slab", "Starts after": "Tie the rebar (Northline Steel)" }, "Add this work");
  await at(sam, job, "/companies"); await add(sam, "Add work", { "What gets done": "Set the columns", "How many people": "4", "First day on site": day(19), "Last day on site": day(20), "Starts after": "Pour the slab (Solid Pour Concrete)", "Has to be ready for": "Slab inspection" }, "Add this work");
  await at(toni, job, "/materials"); await press(toni, /^We have the order/); await read(toni, "order"); await press(toni, /^Change Concrete/); await toni.getByLabel("Promised for").fill(day(16)); await press(toni, "Save"); await said(toni);
  for (const [who, name] of [[rosa, "start"], [pat, "start"], [sam, "start"], [dana, "start"], [casey, "start"]]) { await at(who, job); await read(who, name); }
  await at(rosa, job, "/schedule"); await read(rosa, "schedule"); await at(rosa, job, "/log"); await read(rosa, "log"); await at(rosa, job, "/numbers"); await read(rosa, "numbers");

  // Day 8: the crew is there, the rebar comes.
  await later(8); await at(rosa, job); await read(rosa, "today"); await at(sam, job); await read(sam, "today");
  await at(sam, job, "/materials"); await press(sam, /^It is here: Rebar mats/); await press(sam, "Sign for it"); await said(sam);
  await later(9); await at(sam, job); await read(sam, "today"); await at(sam, job, "/companies"); await press(sam, "Work has started: Tie the rebar"); await said(sam); ok("one press: the crew has started", await button(sam, "It is done: Tie the rebar").isVisible() && await button(sam, /^Work has started: Set the columns/).count() === 0);
  const log = async (page, words, more = {}) => { await at(page, job, "/log"); await press(page, "Write today's page"); const form = page.locator("form.wl-form").first(); await form.getByLabel("What got done").fill(words); for (const [label, value] of Object.entries(more)) await form.getByLabel(label).first().fill(value); await press(page, "Hand it in"); await press(page, "Yes, hand it in"); await said(page); };
  await at(sam, job, "/log"); await read(sam, "log-before"); await press(sam, "Write today's page"); await read(sam, "log-form"); await press(sam, "Close"); await log(sam, "First third of the mats tied");
  await later(10); await at(rosa, job, "/log"); await read(rosa, "log-day-after");
  await later(14); await log(sam, "All mats tied"); await at(sam, job, "/companies"); await press(sam, "It is done: Tie the rebar"); await said(sam); await at(pat, job); await read(pat, "today");

  // Day 15: the plant breaks down the evening before the pour.
  await later(15); await at(pat, job); await read(pat, "today"); await at(toni, job, "/materials"); await read(toni, "before-late"); await press(toni, "Running late: Concrete for the slab"); await press(toni, "2 days"); await toni.getByLabel("Why, in a few words").fill("The plant broke down"); await press(toni, "Tell everybody"); await said(toni);
  for (const who of [rosa, pat, sam, dana, casey]) { await at(who, job); await read(who, "late"); }
  await look(rosa, "story-late");
  for (const who of [rosa, pat, sam]) { await at(who, job); await press(who, /^Got it/); await said(who); }
  // Everybody moves their own days.
  await at(pat, job, "/companies"); await read(pat, "crews"); await press(pat, "Running late: Pour the slab"); await press(pat, "2 days"); await says(pat, "late-form", ["Concrete for the slab is then needed that much later too"]); await press(pat, "Tell everybody"); await said(pat);
  await at(pat, job, "/materials"); await says(pat, "needed-later", ["Concrete for the slab"], ["after it is needed"]);
  await at(sam, job); await read(sam, "pour-late"); await press(sam, /^Got it/); await at(sam, job, "/companies"); await press(sam, "Running late: Set the columns"); await press(sam, "2 days"); await press(sam, "Tell everybody"); await said(sam);
  await at(rosa, job); await read(rosa, "all-late"); await at(rosa, job, "/schedule"); await press(rosa, "Running late: Slab inspection"); await press(rosa, "2 days"); await press(rosa, "Tell everybody"); await said(rosa);
  await at(rosa, job); await press(rosa, /^Got it/); await said(rosa); if (await button(rosa, /^Got it/).count()) { await press(rosa, /^Got it/); await said(rosa); }
  for (const who of [rosa, pat, sam]) { await at(who, job); await says(who, "moved", ["Nothing is late and nothing looks like it will be"], ["after it is needed"]); }
  for (const who of [dana, casey]) { await at(who, job); await read(who, "moved"); }
  await at(rosa, job, "/schedule"); await says(rosa, "schedule-moved", ["Starts: Pour the slab"], ["Look at this"]);
  await later(16); await log(pat, "Forms checked, crew sent home at nine", { "Hours lost": "6" }).catch(async (e) => { console.log(e.message.slice(0, 200)); await read(pat, "log-form"); await log(pat, "Forms checked"); });

  // Day 18: it comes, eight yards short.
  await later(18); await at(rosa, job); await says(rosa, "pour-day", ["Concrete for the slab"], ["not here yet", "after it is needed"]); await at(toni, job, "/materials"); await press(toni, /^It is on the way/); await toni.getByLabel("Left from").fill("Plant 3"); await toni.getByLabel("Miles to the site").fill("12"); await toni.getByTestId("wl-leaving").getByRole("button", { name: /^It is on the way/ }).click(); await said(toni); await read(toni, "road");
  await at(rosa, job); await read(rosa, "on-the-road"); await at(pat, job, "/materials"); await press(pat, "It is here: Concrete for the slab"); const signing = pat.getByTestId("wl-sign"); await signing.getByLabel("How much came").fill("72 cubic yards"); await signing.getByLabel("Something is missing").check(); await signing.getByLabel("What is wrong").fill("Eight yards short"); await signing.getByLabel("No, more is still to come").check(); await signing.getByLabel("The rest comes on, if you know it").fill(day(19)); await press(pat, "Sign for it"); await said(pat);
  await read(pat, "signed"); await at(toni, job, "/materials"); await press(toni, "We take care of it"); await toni.getByLabel("What you do about it, and when").fill("First truck tomorrow"); await press(toni, "Send"); await said(toni); await read(toni, "answered"); await at(rosa, job); await read(rosa, "short");
  await later(19); await at(pat, job); await read(pat, "rest-day"); await at(pat, job, "/materials"); await press(pat, "It is settled: Concrete for the slab"); await press(pat, /^It is here: Concrete/); await pat.getByTestId("wl-sign").getByLabel("How much came").fill("8 cubic yards"); await press(pat, "Sign for it"); await said(pat); await read(pat, "all-here");
  await at(pat, job, "/companies"); await press(pat, "Work has started: Pour the slab"); await said(pat); await press(pat, "It is done: Pour the slab"); await said(pat); await at(pat, job, "/materials"); await says(pat, "used-up", ["Concrete for the slab"], ["Waiting for it"]); await at(sam, job); await read(sam, "after-pour");

  // Day 22 to 25: columns, inspection, something to fix, a change.
  await later(22); await at(sam, job, "/companies"); await press(sam, "Work has started: Set the columns"); await said(sam); await press(sam, "It is done: Set the columns"); await said(sam);
  await later(23); await at(rosa, job); await read(rosa, "inspection-day"); await at(casey, job, "/fixes"); await read(casey, "fixes"); await press(casey, "Add something to fix"); await casey.getByLabel("What is wrong, in a few words").fill("Two anchor bolts are loose"); await casey.getByLabel("Where exactly").fill("Grid B2"); await read(casey, "fix-form"); await press(casey, "Put it on the list"); await said(casey);
  await at(rosa, job, "/schedule"); await press(rosa, "It is done: Slab inspection"); await said(rosa); await at(rosa, job, "/fixes"); await press(rosa, "Hand on: Two anchor bolts are loose"); await rosa.getByLabel("Who fixes it").selectOption({ label: "Northline Steel" }); await press(rosa, "Hand it on"); await said(rosa); await read(rosa, "handed-on");
  await later(24); await at(sam, job); await read(sam, "to-fix"); await at(sam, job, "/fixes"); await press(sam, /^It is fixed/); await sam.getByTestId("wl-say-form").getByRole("button", { name: "It is fixed" }).click(); await said(sam); await at(rosa, job); await read(rosa, "to-check"); await at(rosa, job, "/fixes"); await press(rosa, /^It is good/); await rosa.getByTestId("wl-say-form").getByRole("button").first().click(); await said(rosa); await read(rosa, "fix-good");
  await press(rosa, /^It is fixed/); await rosa.getByTestId("wl-say-form").getByRole("button", { name: "It is fixed" }).click(); await said(rosa); await at(casey, job); await read(casey, "to-check"); await at(casey, job, "/fixes"); await press(casey, /^It is good/); await casey.getByTestId("wl-say-form").getByRole("button").first().click(); await said(casey);
  await at(pat, job, "/questions"); await press(pat, "Propose a change"); const change = pat.getByTestId("wl-ask-form"); await change.getByLabel("Who has to say yes").selectOption({ label: "Bridgeway Builders" }); await change.getByLabel("What changes, in a few words").fill("Thicker slab at the loading dock"); await change.getByLabel("The money").selectOption("more"); await change.getByLabel("How much, in dollars").fill("1800"); await press(pat, "Send the change"); await said(pat);
  await later(25); await at(rosa, job); await read(rosa, "change-waits"); await at(rosa, job, "/questions"); await press(rosa, "Yes: Thicker slab at the loading dock"); await press(rosa, "Yes, we agree"); await said(rosa);
  for (const part of ["week", "numbers"]) { await at(rosa, job, `/${part}`); await read(rosa, part); }

  // Day 42: the handover, and the job is done.
  await later(42); await at(rosa, job); await read(rosa, "handover-day"); await at(rosa, job, "/schedule"); await press(rosa, "It is done: Handover"); await said(rosa); await press(rosa, "Change the job"); await rosa.getByLabel("Where it stands").selectOption({ label: "Done" }); await says(rosa, "will-close", ["nobody can change its materials", "You can open it again"]); await press(rosa, "Save"); await said(rosa);
  for (const who of [rosa, pat, sam, dana, casey]) { await at(who, job); await says(who, "done", ["This job is done"], ["Next deadline", "Look at this first", "Arriving today"]); }
  await at(toni, job, "/materials"); await says(toni, "done", ["This job is done"]);
  await at(rosa, job); await look(rosa, "story-done"); await at(dana, job); await look(dana, "story-done-phone");
  for (const [who, part, names] of [[rosa, "/materials", [/^Add a material/, /^Change (?!the job)/, /^Running late/, /^It is used/]], [pat, "/companies", [/^Add work/, /^Change Pour/, /^Running late/]], [sam, "/schedule", [/^Add a date/, /^Change/, /^Open again/]]]) { await at(who, job, part); for (const name of names) ok(`done: ${who.who} has no button ${name}`, await button(who, name).count() === 0); }
  await at(sam, job, "/log"); ok("the last day can still be written down", await button(sam, "Write today's page").isVisible()); await log(sam, "Swept and packed up");

  // Three weeks later. The numbers stand still, no empty weeks, and nobody owes a page.
  await later(63); for (const who of [rosa, pat, sam, dana, casey, toni]) { await at(who, `${app}/link`); await says(who, "jobs-after", ["Mill Road warehouse", "Done"], ["running late"]); await at(who, job); await read(who, "after"); }
  for (const part of ["materials", "companies", "schedule", "changes"]) { await at(rosa, job, `/${part}`); await says(rosa, `after-${part}`, ["This job was marked as done"], ["The rest comes changed", "not here yet"]); }
  await at(rosa, job, "/log"); await says(rosa, "after-log", [], ["Nothing handed in to you yet", "Write today's page"]); await at(rosa, job, "/numbers"); await says(rosa, "after-numbers", ["Handover"], ["This week so far", "Last week", "No company named"]);
  await at(rosa, job, "/week"); await says(rosa, "after-week", ["Swept and packed up"], ["Nothing was written down", "What comes next", "still running"]);

  // The client finds a crack: that still works in a job that is done.
  await at(dana, job, "/fixes"); await press(dana, "Add something to fix"); await dana.getByLabel("What is wrong, in a few words").fill("A crack by the gate"); if (await dana.getByLabel("Who fixes it").count()) await dana.getByLabel("Who fixes it").selectOption({ label: "Bridgeway Builders" }); await press(dana, "Put it on the list"); await said(dana);
  await at(rosa, `${app}/link`); await says(rosa, "crack-on-list", ["1 waiting for you"]); await at(rosa, job, "/fixes"); await press(rosa, /^It is fixed/); await rosa.getByTestId("wl-say-form").getByRole("button", { name: "It is fixed" }).click(); await said(rosa); await at(dana, job, "/fixes"); await press(dana, /^It is good/); await dana.getByTestId("wl-say-form").getByRole("button").first().click(); await said(dana);

  // The next job takes the free place, with the same companies: nobody types their company again.
  await at(rosa, `${app}/link`); await press(rosa, "Start a job"); await rosa.locator("#wl-job-name").fill("Canal Street garage"); await press(rosa, "Start this job"); await rosa.getByTestId("wl-job").waitFor(); const next = rosa.url(); await at(rosa, next, "/companies"); const again = await invite(rosa, "Solid Pour Concrete", pat.email, "Partner", "Concrete");
  await pat.goto(again); await settle(pat); await read(pat, "second-invite"); await pat.getByRole("button", { name: /^Join/ }).click(); await settle(pat); await at(pat, `${app}/link`); await says(pat, "two-jobs", ["Mill Road warehouse", "Canal Street garage"]);
  await at(rosa, `${app}/link`); ok("one running job is all the plan has", await button(rosa, "Start a job").count() === 0);
  await at(rosa, job); await press(rosa, "Change the job"); await rosa.getByLabel("Where it stands").selectOption({ label: "Running" }); await press(rosa, "Save"); await says(rosa, "no-place", ["All jobs of your plan are running"]);
  await at(rosa, next); await press(rosa, "Change the job"); await rosa.getByLabel("Where it stands").selectOption({ label: "Done" }); await press(rosa, "Save"); await said(rosa); await at(rosa, job); await press(rosa, "Change the job"); await rosa.getByLabel("Where it stands").selectOption({ label: "Running" }); await press(rosa, "Save"); await said(rosa); await says(rosa, "open-again", ["Next deadline"], ["This job is done"]);
});
