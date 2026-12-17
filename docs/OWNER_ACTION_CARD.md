# Owner action card: everything only you can do (written 2026-12-10)

Pick any item, in any order, except where it says "after". Each one says what to do, how long it takes, and what to send back. Nothing here needs a secret in chat. Never paste real customer names or emails into this repo or into chat; summarize ("14 rows, 3 look like tests") instead.

## 1. Look at the database warning (5 minutes, do this first)
1. Supabase dashboard, your project, Reports, Database.
2. Look at the Disk IO graph for the last day. Is the budget recovering (line going back up) or still near zero?
3. Send me: a screenshot, or one line "recovering" / "still low". Do NOT click "Upgrade compute" yet.
Why first: the clean-out queries below read the database, so wait until the budget is back.

## 2. Run the clean-out queries (about 20 minutes, after item 1 says recovering)
File: `docs/TEST_DATA_CLEANOUT_QUERIES.md`. Five read-only selects. Nothing is deleted by them.
1. Supabase, SQL editor, new query.
2. Paste ONE query, press Run, read the result, then the next. Do not run two at once.
3. For query 1 (the client list), mark each row KEEP (real person or business) or TEST (made by us). When unsure, KEEP. Keep this list in your own notes, not in the repo.
4. Send me: "done" plus counts only (for example "12 clients, 9 TEST, 3 KEEP"). Then I draft the delete list for you to approve. Nothing is deleted until you approve that exact list. Back up or export first.

## 3. Your decisions (10 minutes, just reply with letters)
- **D5 (settled: B later)** Heavy effects (story-scroll, 3D):** A now / B later / C never. My pick: B.
- **D6 (settled: A wait)** Property listings: A wait for demand / B pilot with entered listings. My pick: A.
- **D7 (settled: A Spanish-speaking regions)** First region after the US: A Spanish-speaking regions / B Canada / C UK / D other. My pick: A.
- **D8 Booking:** A requests you approve first (safest) / B instant booking with no double booking (needs a database rule). My pick: A first, B later.
  **Settled 2026-12-10 (owner said "whatever you recommend"): A, approval-first.** Instant booking stays a later option.
- **D9 (settled: B display only)** Menu shops taking orders through NXQX: A yes now / B menu display only for now. My pick: B for now.

## 4. Phone test of the story-scroll page (10 minutes)
The page is `docs/prototypes/story-scroll/index.html` in this repo. It is a file, not a website, so it will not open from GitHub on your phone. Easiest ways:
- Option A: on your computer, download the repo file, open it in your browser, press F12, click the phone icon (device toolbar), pick a phone size, and scroll. Not as true as a real phone, but good enough for a first look.
- Option B: tell me "publish it" and I publish it as a private page with a link you can open on your phone. It would be hosted on claude.ai; say yes first.
Send me: smooth or janky, and anything that looks odd (a screenshot helps).

## 5. The combined site deploy (when you are ready; about 10 minutes of clicking)
Builds are OFF and must stay off until you decide. A deploy makes everything built-but-not-live go live (examples grouping, portal notes, template fixes). Say "let's deploy" and I will:
1. Run the full parity check and read the last deploy log first.
2. Start the guarded function-deploy run myself (only the action you approved).
3. Give you the run link and this card:

| Field in the "Run workflow" form | What to pick or type |
|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` (never `main`) |
| Choose validation or explicit runtime mutation | the exact action name I give you (for example `deploy_functions`) |
| Confirmation box | `APPLY-NXQ-SUPABASE-STAGING` for a change; blank for a read-only validation |

Your click path: open the run, Review deployments, tick `nxq-staging`, Approve and deploy. That click is always yours.
The Netlify site deploy for the portal is a separate step; I will tell you before it spends credits.

## 6. Money and people (when funds allow; not before)
Order from `docs/PLUG_IN_CHECKLIST.md`: paid plans, model-provider key, Stripe live. Then the lawyer review (`docs/LAWYER_QUESTIONS.md`: mark each question before-first-client / before-non-US / later), then your first paying client. Also: talk to a few creators, and read and rewrite `docs/CREATOR_GUIDES_DRAFTS.md` in your own voice.

## 7. If you only have 5 minutes
Do item 1 (the Disk IO look) and reply to D8 with a letter. Those two unlock the most.

## Update 2026-12-10
D5, D6, D7, D8 and D9 are all settled (owner accepted my picks). The story-scroll page was published as a private page for a phone test; the link is in chat, not in this public repo. The Disk IO banner disappeared on its own, which is a good sign but not proof; item 1 (look at the graph) is still the way to be sure.

## Update 2026-12-11
The clean-out (item 2 above and the delete script) is on hold until the project has paid backups; see the handoff START HERE block for the exact order to resume. Key rotation also waits (see `docs/KEY_ROTATION_PLAN.md`). Nothing here needs doing while you travel.

## Update 2026-12-11
The open booking and stock decisions are collected in `docs/OWNER_DECISIONS_2026-12.md`.
