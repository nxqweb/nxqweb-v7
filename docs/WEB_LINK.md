# Terium Web Link

One shared page for every company on the same job: materials, crews, deadlines. Its own product: a company can use it without a website. Started 2026-12-29. **Nothing is applied or published, and the pages are switched off (`webLinkOn` in `src/lib/webLinkConfig.ts`).**

| Part | State |
|---|---|
| 1. The wall between companies, with the data behind the pages | draft 92, waits for the owner's yes |
| 2. Pages for phone and computer | built 2026-12-29, switched off |
| 3. Late warnings: what a late thing holds up, "Running late", "Got it" | built 2026-12-29, switched off |
| 4. Buying only Web Link, and the owner's page for the switch and the number of jobs | built 2026-12-30, switched off |
| 5a. Signing for deliveries, questions, changes both sides agree to | built 2026-12-30, switched off |
| 5b. Daily log and fix list | built 2026-12-30, switched off |
| 5c. Papers and photos | later, only after the upload check is proven on staging |
| 6. Numbers, one week on one page, a page that explains it | built 2026-12-30, switched off |
| 7. A whole made-up job from start to end, and what it showed | played 2026-12-30, all fixed, switched off |

## Who sees what

| On the job as | Sees | Changes |
|---|---|---|
| The company running it | everything except what another company keeps to itself | everything it sees, who gets in |
| Partner | what is shared with the job, everything of its own | its own lines, its own suppliers, its own daily log |
| Supplier | the materials it was named for, the companies it brings them to, questions and things to fix with them | status, promised date, where it left, distance, arrival, its answers. Never "it has arrived" |
| Viewer (client, inspector) | the job, shared deadlines, questions and things to fix with the company running it | only its own questions and answers, what it puts on the fix list, and a yes or no to a change sent to it |

Every line says who may see it: the whole job, only the company running it, or only its own company. Only the company it belongs to can change that. A private note and a cost at a line go to nobody else, ever.

## How the wall works

- No browser can read or write a table directly. Everything goes through the `link_` functions.
- Each one first finds the company's seat on that job (`nxq_link_seat`). No seat gives the same answer as a job that does not exist.
- `nxq_link_sees` is the one place that decides what a seat sees. A new kind of line has to use it, in the page and in the record.
- The record of changes follows the line: hiding a line hides its past, opening one does not tell what it was called while it was private. Costs and notes are never in it.
- A supplier is only known to the company running the job and to the company that brought it. A viewer is only known to the company running the job.
- An invitation is for one email address and one use, runs out after 14 days, and its code is shown once. No email is sent: the link is copied by hand.
- Going off a job closes it at once and removes what that company kept to itself. What it shared stays.

The test (`docs/drafts/migrations/92_web_link.test.sql`) puts a marker on every line and note of seven made-up companies and compares exactly which markers each login can get. **Adding a field, a list or a function: add it to that test first.**

## The pages

`/link` (jobs), `/link/company`, `/link/plan`, `/link/join`, and per job `/link/job/<id>` with today, materials, companies, schedule, questions, fixes, log, numbers, week and changes. `/web-link` explains it to everybody. On a phone the row at the bottom holds five; what does not fit is behind More. Shell and addresses: `src/pages/WebLink.tsx`. Screens: `src/components/weblink/`. Everything that thinks (what is late, arrival, three weeks ahead, which button a company gets): `src/lib/webLink.ts`. The way to the database: `src/lib/webLinkApi.ts`.

- With the switch off, `/link` and `/web-link` are pages that do not exist, and nothing links to them.
- The pages only leave out buttons that would be refused. The database decides.
- A form that is open while somebody else saves takes in their news and keeps what was typed.
- An arrival worked out from the distance always says "estimate". A time somebody typed is never replaced.
- Tests: `scripts/test-web-link.mjs` (offline), `scripts/manual/web-link-e2e.mjs` (six made-up companies in a real browser against a local database) and `scripts/manual/web-link-story.mjs` (one job over nine weeks, day by day, with a load that comes late).

## Running late

- **Who says it:** whoever may change the line (`link_say_late`). It moves the days and tells everybody who can see that line, with a reason. Without a new day the old one stays and the message says the new one is not known yet.
- **Who reads it:** exactly who sees the line. A supplier of another partner is "A supplier", in the message and in the record. A message goes away by itself when the thing is here or done, is on time again, gets another supplier, or is opened to more companies (it was not written for them).
- **At the top of the job** it stands only for companies it touches, until one person there presses "Got it" (`link_got_it`). "Got it" counts for the company, not the person, and only for the message that was on the screen. We don't record who merely opened a page.
- **What it holds up** (`lateChain` in `src/lib/webLink.ts`): material, the work that waits for it, the work that starts after that, the date it has to be ready for, the date after that. Free days in between swallow a delay. Counted in calendar days, only along lines the company sees, so two companies can see different ends of the same chain. An unknown delay warns only what comes within two weeks.
- **When a crew moves,** what it waits for is needed later, or sooner, by the same days (`link_save`). Only materials of the same company that are not here yet, and not when another crew needs them before that. The record says so. Without this everybody went on reading "too late" about a day that was gone.
- A line that is later than first planned stops standing under "Look at this first" once the company knows it and nothing waits for it: it is the new plan.
- No email and no text message is sent. It shows inside Web Link.

## When a job is done

The company running it marks it as done under "Change the job". The page says first what is still open.

- **Its plan stands** (`nxq_link_open_job`): no new or changed materials, work or dates, nothing signed for or said to be late, for everybody. Without that, a plan for one job would be enough for any number of them.
- **What comes after the work goes on:** the fix list, questions and changes, settling a problem with a delivery, private notes, inviting and removing companies, reading everything. The last pages of the daily log can still be written, up to the day the job was marked as done.
- The numbers and the weeks stop at that day. Nothing in it is late any more.
- It frees its place in the plan. A lead can open it again if there is a place, and the day it was done is forgotten.

## Signing for what came

- **Who signs** (`link_sign`): the company the material belongs to, or the one running the job. Never the one that brought it. It keeps how much came, when, the ticket number, what is missing, broken or wrong, and the name of who signed.
- **More still to come:** the line is open again, with the day of the rest, and goes on warning whoever waits for it.
- **What was wrong** is read by those two and by the company that brought it. The other partners read only that it came and how much.
- The one that brought it answers "we take care of it" or "we see it differently"; the side that took it says when it is settled. Until then it stays under "Look at this first".
- A signature is never changed. The company that signed can take the newest one back as long as nobody has answered. A line with a signature can't be removed, can't get another supplier and can't be hidden from those who see it.

## Questions and changes

- Always between two companies (`link_asks`), and only between those that may know each other. **The company running the job does not read what two others ask each other.** A question between partners can be opened to all partners on purpose; a change never.
- A **change** has words, money and days, more or less or not known. A lead sends it, a lead of the other company says yes or no. With the yes it counts for both and can't be taken back; only another change changes it again. It moves no date and no plan by itself.
- A question or change can name a line on the job, only one that both companies see. If the line is hidden later, its name disappears there too.
- When a company goes off the job, what was open with it is closed. What was answered stays, for both.
- Numbers count per pair of companies, so nobody can tell how many changes others have.
- What waits for an answer stands at the top of the job, on the list of jobs and as a dot at the tab. No email is sent.
- The agreed total is our record of what both typed. It is not a contract, an invoice or a payment.

## The fix list

- One company puts something on the list for another one, or for itself (`link_fixes`): what is wrong, where, who fixes it, by when, urgent or not. The same pairs as for a question; only the company running the job and partners keep a list of their own. An inspector who only looks can give things to the company running the job.
- **Who reads it:** the two it is between, and the company running the job, because that one hands everything over in the end. Other partners don't. A partner can keep a thing on its own list to itself.
- **Who says what** (`link_fix_say`): the company that fixes it says "fixed" or "not ours" (with a reason). Only the one that found it says "good", "not good yet", takes it back or moves the day. Both can write a line. Everything said stays below it, with name and time. On an own list, fixed is the end.
- Something open can be **handed on** to another company, mostly an own supplier. It becomes a second item, and only the company that handed it on and the one running the job see that the two belong together. The first one stays open until its own company says fixed.
- Each answer carries the version that was on the screen, so nobody says "good" to something that changed in the meantime.
- A company that goes off the job closes what is open with it.

## The daily log

- One page per company and day (`link_days`): weather, temperature, people, what got done, what held them up and the hours lost, visitors and inspections, and whether somebody was hurt or it was close. Partners and the company running the job keep one, suppliers and viewers don't.
- **Until it is handed in only the company itself sees it.** Then it is read by the company running the job, by all partners too, or by nobody else, as the company picked. What happened with safety is only read by the company itself and the one running the job, whatever was picked; the page asks for no names and nothing about anybody's health.
- Handed in, it stands: for one hour the company can open it again, later it can only add lines with their own name and time. A page handed in two or more days later says so.
- Two colleagues on the same page: the second one gets the first one's words in before saving, and nothing typed is lost.
- The page offers what the job knows already: own crews planned that day and deliveries the company signed for.
- The company running the job reads who had work planned on a day and handed nothing in.
- It does not replace an accident report or anything else the law asks for.

## Numbers

`/link/job/<id>/numbers`, for the company running the job and for partners. Suppliers and viewers have no such page and get nothing for it from the database. Everything is counted from what that company sees on the job anyway (`src/lib/webLinkNumbers.ts`), so two companies can read different numbers. No number is about a person.

- **Came as promised** counts from the day that was promised first, or the day it was needed if nobody promised one. A supplier can't get on time by moving the promise. What is still out after that day counts as late. Under three deliveries the page says that it is too few to judge.
- **The first day** (`nxq_link_first`) is free to change while the job is only planned and for one day after somebody typed it. Then it stands. Saying "running late" is never planning. When a line is opened to more companies it starts new, so nobody reads a day from the time it was private. Who gets it: for a delivery only those who may talk about that delivery, for a promised day the company the material belongs to and the one running the job, for a date the one running the job and the partners.
- **Hours lost** come from handed-in log pages the company may read (`link_weeks`, the last 26 weeks). The hours of all companies are added up.
- Changes in money are only the ones that company agreed to itself.

## One week on one page

`/link/job/<id>/week`: a week to read, print or save as PDF. On Monday and Tuesday the start of the job points to the last one. **Nothing is sent and nothing is kept**, the words on top included.

- **For our own company:** everything that company reads, also what is late.
- **For somebody else:** only what is shared with the whole job. Company names, lateness, money, questions, the fix list and safety are left out, and the page says so, so the company tells its client about a delay itself.

## The page that explains it

`/web-link` (`src/pages/PublicWebLink.tsx`, words in `src/lib/aboutWebLink.ts`). Two examples to press: a late load worked out by the same code as on a real job, and five lines seen through four pairs of eyes. No price, nothing about government work. `scripts/test-web-link-page.mjs` ties every claim to the code behind it: whoever takes a feature away has to change the page too.

## Buying it

A company needs no website and is no client in our lists: `public.clients` never hears of it. The company running a job needs a plan, everyone it invites is free. A plan is only a number: how many jobs it may run at the same time.

1. A lead makes a login at `/link`, types the company and asks for a number of jobs at `/link/plan`.
2. The owner reads it at `/owner/web-link` (with an email address to write to) and answers in words, with a Stripe payment link if there is one. **The price stands only in that answer and on the payment page. No page and no table names one.**
3. The company pays and presses "I have paid". That opens nothing by itself.
4. The owner checks the money and opens the jobs. The payment page gets `link-<company id>` as its reference, so the payment says whose it is.

- Only leads see the plan and the price. An answer lands only on the question the owner had on the screen, and nobody says "paid" to an offer that changed in the meantime.
- A company that changes to another number pays through a new link: end the old monthly payment in Stripe, both pages say so.
- Stopping: the company asks, the owner ends the payment in Stripe and then the plan. Jobs that run stay open until they are marked as done, for everybody on them; a new one does not start.
- The owner can also type a number by hand, for a trial. The owner never sees what is on a job.
- The owner gets a message for each question, payment and stop (at most ten an hour of each kind). The emails for them need the functions deploy; the page and the line on the owner's first page don't.
- By hand for now: Stripe does not switch a plan on or off by itself, and a payment that fails later has to be seen in Stripe.
- Test: `scripts/manual/web-link-plan-e2e.mjs` plays both sides in a real browser.

## What it does not keep

No tracking of a truck, a phone or a person, and nobody's email is read. Distance and arrival are typed or worked out from the distance, and marked as a guess. Once an invitation is used, its email address is gone. A person's name stays at what they signed or answered, also after their login is gone, because the other company relies on it.

## Opening it, each step its own yes

1. Draft 92. Afterwards it is off and every company may run 0 jobs.
2. `webLinkOn` to true, with a site publish. This opens `/link` and `/web-link` and the links to them on the home page and at the bottom of the public pages.
3. The owner turns it on at `/owner/web-link` and answers the companies that ask. Joining somebody else's job is always free.
4. For the emails about it: the next functions deploy (`_shared/notification-email.ts`).

## Not done or not proven

- A job can't be copied: the next one with the same companies starts empty, and they are invited again (their login and company stay).
- `delete_my_data` (draft 64) does not close a company here yet.
- The step "check your email" after signing up was not tried: the local copy confirms by itself.
- Never tried on a real phone. Only tried on a local database. Never tried with a real Stripe payment. The week was printed to a PDF by the test browser, never on a real printer. Files and photos are not part of it yet, also not at the fix list and the daily log.
- A company can't delete itself yet. The terms and privacy texts about Web Link show once it is on, and still wait for a lawyer like the rest of those pages.
- No word on any page may say or hint that it is approved for government work.
