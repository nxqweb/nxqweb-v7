# What stands between today and "receptionist and websites ready, except Stripe and the AI keys" (2026-12-11)

> **Status update 2026-12-21:** migrations 306 to 311 are applied to staging (checked 2026-12-21 with the read-only connector). Rows below that say "not applied" or "apply" for 306-311 are history from before those runs.

Written after the owner asked for the receptionist and the websites to be launch-ready apart from payments and the AI provider key. This is an honest gap list, not a status claim: nothing here says "100%". Facts about outside vendors are general knowledge and UNVERIFIED (the session's network is limited); the lawyer and the vendor's own terms decide them.

## One thing to know first
The receptionist needs more than the AI key: it also needs a **phone vendor account and number** (an outside service, the owner's decision and money), and real phone calls to test with. No amount of code on our side removes that. Everything on our side can be finished and proven against a pretend vendor first; that is what was built.

## A. Receptionist (plan: `docs/AI_RECEPTIONIST_PLAN.md`)
| Piece | State today | Waits on |
|---|---|---|
| Database side (settings, numbers, calls, minute ledger, gate) | Real migration file 306, local tests and planted-bug checks pass, NOT applied | Owner-approved guarded staging apply |
| Webhook function (signature check, gate order, disclosure first, cost reservation, lead and booking request, stuck-call sweep) | Finished draft with a pretend vendor, 24+ planted-bug checks, NOT deployed | Function adoption and guarded deploy (gated) |
| Client page "My calls" (status, minutes, hand-off number, urgent words, call list, opening preview) | Built, tested, browser-checked, HIDDEN behind a switch | Migration 306 applied, then flip one switch (a site deploy) |
| Owner page (master switch, allow a client, minute limits, numbers, health, stuck calls) | Built, tested, routed behind the owner guard, not linked | Same |
| Real vendor adapter (the live voice) | Not built: only the vendor-neutral adapter and the pretend vendor exist | Owner picks a vendor (direction chosen: neutral adapter now, then an all-in-one voice vendor in TEST mode), vendor account, then I write the adapter from the vendor's current docs |
| Human hand-off ("the 1%") | Designed and in the draft: unsure twice, an emergency word, or "let me talk to a person" forwards to the business's own number; minute cap or busy also forwards | Proven only with a pretend vendor; real forwarding is vendor-specific |
| Owner decisions in plan section 11 | Fair-use minutes, transcripts (off by default), hand-off behaviour, which plan includes it, first test client | Owner |
| Lawyer read of the disclosure and recording wording | Wording is fixed in code; recording rules differ by state | Lawyer (launch gate for this feature) |
| Website line "an AI answers when we cannot" | Not built (must appear only when the receptionist is live for that client) | After the above; small builder change (gated deploy) |
| Real-call quality (delay, accents, noise, interruptions) | Cannot be tested offline | Real test calls in vendor TEST mode |
| Plan entitlement | Uses the lead-capture gate for now | A migration and a plan decision |

## B. Websites and the rest of the product
| Piece | State today | Waits on |
|---|---|---|
| Site deploy of everything newer than the last (examples grouping, portal notes, template v2 changes, right-to-left fix, assistant button, new screens) | Built, tests pass, NOT live | Owner-approved site deploy |
| Fresh test build of a creator site on the deployed builder | Not done | Owner OK (uses build credits) |
| A full real Arabic site | Not done; layout checked offline only | Same build |
| Story-scroll on a real phone | Only an emulated phone-size check | Borrowed phone |
| Failed-build token reservation (F15) | Owner-only release function is a parked draft | Owner decision on refunds, then migration |
| Per-location stock | Migration 307 ready (not applied), screen built (hidden), selling does NOT take stock from a place yet | Apply, then the separate gated order-path change (S4: only when a shop needs it) |
| Places setup for a shop | GAP FOUND and FIXED IN A DRAFT: 307 had no function to add a place, a spot or a low-stock mark. Draft 23 adds them (20 planted bugs caught). The screen does not use them yet | Apply 306 to 309 first, then promote draft 23 as 310 (needs approval), then add the form to the screen |
| Return an item to stock from the orders page | Database function exists in 307; no screen yet | Orders-page change (gated deploy) |
| Booking confirm, cancel, free times | Migrations 308 and 309 ready (not applied); owner page controls and visitor filter built, hidden behind switches | `btree_gist` check on the hosted database, apply, flip two switches |
| Booking: the request form still accepts a time already taken, and declining a request does not cancel its appointment | Known; screen blocks decline while an appointment exists | The gated change to applied functions (`docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`) |
| Real clients, domains, email delivery proof, paid plans, backups, test-data clean-out, key rotation | Owner actions in `docs/OWNER_ACTION_CARD.md` and `docs/PLUG_IN_CHECKLIST.md` | Owner |
| Lawyer review of legal pages and the receptionist wording | Question list in `docs/LAWYER_QUESTIONS.md` | Lawyer |

## C. A sensible order
1. Owner: look at `btree_gist` (Database, Extensions), pick the phone vendor direction in TEST mode, answer plan section 11, get on a paid plan with backups.
2. Guarded staging apply of 306 to 309 together (read-only validation first, read the dry-run log, apply only if it lists exactly those four).
3. Guarded function deploy of the receptionist webhook (switch stays OFF).
4. One combined site deploy; flip the receptionist, places and booking switches one at a time, each with a read-back.
5. Vendor TEST account, real adapter, demo calls on one non-QA staging client, read the call record, the ledger and the cost settlement.
6. Lawyer read, then first pilot clients.
