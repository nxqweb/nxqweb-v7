# Open owner decisions on one page (written 2026-12-11)

Every decision that is waiting on the owner, in one place. Each has labelled options and a recommended pick. A recommendation is NOT a decision: nothing below is settled until the owner answers it (D5 to D9 are already settled, see `docs/OWNER_ACTION_CARD.md`). None of these needs a secret, a deploy or a database change to answer.

**Settled 2026-12-11 (owner answered in chat): B1 A, B2 A, S1 A, S2 A.** These settle the DESIGN only; every migration and apply step stays gated and needs its own approval. **2026-12-12 (owner said "whatever you recommend" in chat; settles design only): S3 A, S4 A** (my recommended picks, recorded as given). B4 is done: `btree_gist` was switched on in the dashboard on 2026-12-11. B3 (appointment retention, my pick: wait for the lawyer) and the taste questions are still open.

How to answer: reply with the numbers and letters, for example "B1 A, B2 A, S1 A". Anything not answered stays parked.

## Booking (details: `docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`)

| # | Question | Options | My pick |
|---|---|---|---|
| B1 (SETTLED: A) | How does the request list show a confirmed booking? | **A** show it without changing the request itself, so the guard against fake confirmations stays whole. **B** change that guard so the request row itself says confirmed. | **A** |
| B2 (SETTLED: A) | When a business declines or cancels a request that already has a confirmed appointment? | **A** the appointment is cancelled too and the time frees up. **B** refuse until the business cancels the appointment first. | **A** |
| B3 | How long may old appointment times be kept (no names attached)? | **A** 90 days after the visit, like requests. **B** wait for the lawyer (question 45) and keep nothing scheduled meanwhile. | **B** |
| B4 | Will you look at whether the `btree_gist` extension is offered on the hosted plan? (read-only, about 2 minutes: Database, then Extensions, search `btree_gist`; tell me "listed" or "not listed") | **A** yes. **B** later. | **A** (blocks the whole booking plan if it is missing) |

## Shop stock (details: `docs/W3_STOCK_WIRING_APPROVAL_PACKAGE.md`)

| # | Question | Options | My pick |
|---|---|---|---|
| S1 (SETTLED: A) | One source of truth for stock once a store uses locations? | **A** location counts are the truth and the product counts become their sum, kept in step by a trigger (existing pages keep working; needs the most careful tests). **B** write to both and run a daily reconciliation (simpler, can drift). | **A** |
| S2 (SETTLED: A) | A refund after delivery: does the item go back into stock automatically? | **A** never automatically; the owner uses an explicit "return to stock" action. **B** automatically. | **A** |
| S3 | A store with exactly one active location: use it without asking at checkout? | **A** yes. **B** always ask. | **A** |
| S4 | When may the stock wiring be promoted to the live checkout? | **A** only when a shop client needs per-location stock. **B** sooner, as preparation. | **A** |

## Outside accounts and the spending hold (decided 2026-12-14)

| # | Question | Options | Decision |
|---|---|---|---|
| A1 (SETTLED: A) | When do the voice, payment-provider and AI-key accounts open, given the hold (no card, no paid keys, no lawyer) to about July 2027? | **A** open nothing until the hold ends; launch June 16, 2027 in manual mode (AI Desk copy-paste, free creator sites, no live payments). **B** open test-mode accounts early, only if each is confirmed free with no card. **C** lift the hold for one item only (for example the production database with backups). | **A** |

Notes: re-check the test-mode question in March 2027 (Claude lists each provider's current pricing first; the owner decides then, and any provider needing a card stays closed). The hold-lifting option for backups (C) is the first one to revisit if wave 1 runs on staging with real people. Opening any account is still a gated step needing the owner's explicit yes. Timeline: `docs/LAUNCH_PLAN_JUNE16.md`.

## Product gating (G1 decided 2026-12-14, G2 decided 2026-12-15)

| # | Question | Options | Decision |
|---|---|---|---|
| G1 (SETTLED: A) | Booking (and the other separate products) is open to every client because the screens sit behind one global switch, not a per-client product check. What now? | **A** keep it open for the test clients on staging only; make per-client product gating a launch blocker before any real client. **B** switch it off again and redeploy. **C** build the gating first. | **A** |
| G2 (SETTLED: A, 2026-12-15) | How does a client "have" a product (`docs/PRODUCT_GATING_DESIGN.md`, Decision 1)? | **A** add-on rows per client: one row per product the client holds, each with its own tier and status. **B** extra feature rows inside the Business plan. **C** a separate project per product. | **A** (owner, in chat). Draft 25 is already built this way. Promoting it to a real migration is a separate gated step and needs its own yes. **Promotion approved 2026-12-15: draft 25 is migration 312, draft 26 is migration 313 (not applied)** |

Notes: the gate must cover BOTH the screen and the database functions (a hidden card alone is not enough). It needs a migration (gated) and a design pass; no real client may be given Booking, Commerce, Menu, Membership or other add-on screens until it exists. The same check should be done for every other switch that is on (members, stock, receptionist stay hidden). Do not write prices in this public repository.

## Small taste questions (low priority; defaults are fine)

| # | Question | My default |
|---|---|---|
| T1 | Portal tabs: which tab order feels right; do Reports and Account become icons on a small phone; does the place switcher sit in the Shop tab only or in the page header everywhere? (`docs/prototypes/portal-tabs/`) | order as in the sketch; icons on phones; switcher in the Shop tab |
| T2 | Booking screen: does the first version need the choice of person (a one-person business only needs "the shop")? Does the week start on Monday or Sunday per region? Do declined requests stay visible for a few days? (`docs/prototypes/booking-calendar/`) | hide the person choice for one-person businesses; follow the region; keep declined for 7 days |

## Things only you can do (unchanged, details in `docs/OWNER_ACTION_CARD.md`)

- Paid plan, then backup, then the test-data clean-out (the order is in `docs/NXQ_RUNTIME_HANDOFF.md`, START HERE).
- Key rotation, last, once the AI, payment and email keys exist.
- Lawyer review after the payment provider is live and before the first paying client (`docs/LAWYER_QUESTIONS.md`, 45 questions).
- Borrow a phone for the story-scroll page test.
- While you travel: no deploys, no key changes, no migrations; builds stay off.
