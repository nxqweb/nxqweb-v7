# Terium Web Link

One shared page for every company on the same job: materials, crews, deadlines. Its own product: a company can use it without a website. Started 2026-12-29. **Nothing is applied or published, and the pages are switched off (`webLinkOn` in `src/lib/webLinkConfig.ts`).**

| Part | State |
|---|---|
| 1. The wall between companies, with the data behind the pages | draft 92, waits for the owner's yes |
| 2. Pages for phone and computer | built 2026-12-29, switched off |
| 3. Late warnings: what a late thing holds up, "Running late", "Got it" | built 2026-12-29, switched off |
| 4. Buying only Web Link, and the owner's page for the switch and the number of jobs | next |
| 5. Deliveries, questions and changes, papers, daily log | later (papers only after the upload check is proven on staging) |
| 6. Numbers, Monday summary, a page that explains it | later |
| 7. A whole made-up job from start to end | last |

## Who sees what

| On the job as | Sees | Changes |
|---|---|---|
| The company running it | everything except what another company keeps to itself | everything it sees, who gets in |
| Partner | what is shared with the job, everything of its own | its own lines, its own suppliers |
| Supplier | the materials it was named for, the companies it brings them to | status, promised date, where it left, distance, arrival. Never "it has arrived" |
| Viewer (client, inspector) | the job, shared deadlines | nothing |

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

`/link` (jobs), `/link/company`, `/link/join`, and per job `/link/job/<id>` with today, materials, companies, schedule and changes. Shell and addresses: `src/pages/WebLink.tsx`. Screens: `src/components/weblink/`. Everything that thinks (what is late, arrival, three weeks ahead, which button a company gets): `src/lib/webLink.ts`. The way to the database: `src/lib/webLinkApi.ts`.

- With the switch off, `/link` is a page that does not exist, and nothing links to it.
- The pages only leave out buttons that would be refused. The database decides.
- A form that is open while somebody else saves takes in their news and keeps what was typed.
- An arrival worked out from the distance always says "estimate". A time somebody typed is never replaced.
- Tests: `scripts/test-web-link.mjs` (offline), `scripts/manual/web-link-e2e.mjs` (six made-up companies in a real browser against a local database).

## Running late

- **Who says it:** whoever may change the line (`link_say_late`). It moves the days and tells everybody who can see that line, with a reason. Without a new day the old one stays and the message says the new one is not known yet.
- **Who reads it:** exactly who sees the line. A supplier of another partner is "A supplier", in the message and in the record. A message goes away by itself when the thing is here or done, is on time again, gets another supplier, or is opened to more companies (it was not written for them).
- **At the top of the job** it stands only for companies it touches, until one person there presses "Got it" (`link_got_it`). "Got it" counts for the company, not the person, and only for the message that was on the screen. We don't record who merely opened a page.
- **What it holds up** (`lateChain` in `src/lib/webLink.ts`): material, the work that waits for it, the work that starts after that, the date it has to be ready for, the date after that. Free days in between swallow a delay. Counted in calendar days, only along lines the company sees, so two companies can see different ends of the same chain. An unknown delay warns only what comes within two weeks.
- No email and no text message is sent. It shows inside Web Link.

## What it does not keep

No tracking of a truck, a phone or a person, and nobody's email is read. Distance and arrival are typed or worked out from the distance, and marked as a guess. Once an invitation is used, its email address is gone.

## Opening it, each step its own yes

1. Draft 92. Afterwards it is off and every company may run 0 jobs.
2. `webLinkOn` to true, with a site publish.
3. The owner turns it on (`owner_save_link`, no page for it before part 4) and says how many jobs a company may run. Joining somebody else's job is always free.

## Not done or not proven

- `delete_my_data` (draft 64) does not close a company here yet.
- The step "check your email" after signing up was not tried: the local copy confirms by itself.
- Never tried on a real phone. Only tried on a local database. Files, two-step sign-in for companies and billing are not part of it yet.
- No word on any page may say or hint that it is approved for government work.
