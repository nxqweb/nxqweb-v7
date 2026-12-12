# Build map: what is left to build and what it waits on (2026-12-10)

Made from the owner's progress dashboard (80% average of all rows, explicitly not a launch score) plus the repo. It sorts every unfinished row by what it is actually waiting on, so "left" is not one blurry number. Percentages are the dashboard's own; this file does not invent new ones. The evidence-based status stays in the canonical launch checklist in `docs/NXQ_RUNTIME_HANDOFF.md` (code / staged migrations / live verification kept separate).

## 1. Built, waiting only for a gated deploy or apply (I need approval; no new code)
- Site deploy of everything newer than the last one: examples grouping, portal notes, template v2 changes, the right-to-left fix, chatbot widget, attention map (rows: Website Q&A chatbot, Screen attention map, Site deploy Oct 29 verify, Multi-page template v2).
- Drafts 05-08 and 3 function tidy-ups (row: Security + bug-fix drafts): need owner approval, then guarded apply/deploy.
- Logo/background and Reviews section parked patches.
- Draft 20 (per-location stock): the `reserved_quantity` fix is done and locally tested (2026-12-10); sale/return wiring and the sum-over-locations sync are still open before promotion.

## 2. Waiting on the owner (money, keys, people), not on code
- Paid plans, model-provider key, Stripe live (`docs/PLUG_IN_CHECKLIST.md` for order). Rows: Real payment checkout, AI Receptionist, Candle client Stripe link.
- Production database: the current project goes paid; clean-out queries (never run) then a gated delete list. Row: Production Supabase.
- Lawyer review (`docs/LAWYER_QUESTIONS.md`), owner plans it after Stripe live. Not before the first paying client. Row: Legal pages.
- Real clients: first client's products and content, pilot with 2 to 5 local clients, creator conversations. Rows: First real client launch, Pilot.
- Decisions D5 to D9 (`docs/MASTER_PLAN.md`).
- Weekly evidence refresh (last done Nov 18): a recurring owner/Claude routine, needs a decision on who runs it.

## 3. Code that can still be written (safe scope first)
Safe now (docs, pure modules, tests, parked drafts):
- Unverified-facts pass: DONE as far as possible on 2026-12-10 (`docs/UNVERIFIED_FACTS.md`): `btree_gist` verified locally; NCMEC, Stripe and Zillow facts need network access to their sites or a read by the owner and lawyer.
- Draft delete list for test data (after the owner runs the clean-out queries).
- Preset configurators (Level 3 builders): row is 0%; needs a design first (what a "preset" is for each industry), which is a real product decision.
- Merge-side-branches plan (row at 15%): plan exists; the merge itself is destructive-adjacent and gated.
- Menu product (row 50%): menu supplies design exists (`W5`); building it waits on D9.
- Booking (row 80%): approval-first vs instant is D8; no-double-booking now exists as a PARKED, tested draft 21 (local only, not applied); the visitor free-time list is PARKED draft 22 (local only); the portal calendar screen exists as a clickable sketch (`docs/prototypes/booking-calendar/`), the visitor time picker is a clickable sketch too (`docs/prototypes/booking-picker/`), and the gated changes to applied functions are design only (`W4`, `W4_BOOKING_GATED_CHANGES_DESIGN.md`).
- Membership (row 90%): phone pass is design only (`W7`).
- Waitlist and add-on packs (row 40%): drafts, switched OFF.
Gated to ship: any migration, any Edge function change that must be deployed, any portal or template change (site deploy).

## 4. Not built at all yet (from the worldwide plan, none of it live)
Languages in the portal and builder (switcher in the template is hidden), the content-safety review queue and hold flow (scanner exists, nothing wired), per-location stock UI and spots, sale-takes-stock wiring, booking calendar, menu supplies, membership passes, receptionist plus daily AI summary, property listings, portal tab layout (sketch only), tier cost review (private sheet).

## 5. Dashboard honesty fixes the owner can apply (I do not have its source)
- Keep the "not a launch score" label. Consider three headline numbers matching the canonical checklist: code complete, staged migrations, live verification.
- Mark rows "built, not live" when a site deploy is the only thing missing.
- Replace the commit-pace date with nothing; commits are not progress.
- Add rows for: draft 20 `reserved_quantity` fix, unverified-facts pass, lawyer review (owner), clean-out queries (owner), story-scroll phone test (owner).

## 6. Suggested order when funds and approvals allow
1. Owner: clean-out queries, D5 to D9 picks, phone test of story-scroll.
2. Claude (safe): unverified-facts pass, then delete-list draft.
3. Owner approval: one combined site deploy plus one guarded function deploy, then a verification pass on live pages.
4. Owner money: paid plans, keys, Stripe live, then lawyer review, then first paying client.
5. Build next (needs your picks): stock UI and spots, booking calendar, menu supplies, language picker, in that order of demand.

**2026-12-11 pointers:** clickable sketches are indexed in `docs/prototypes/README.md` (calendar, visitor picker, stock page, portal tabs, story scroll); the steps for turning a parked draft into a real migration are in `docs/DRAFT_PROMOTION_RUNBOOK_2026-12.md`.

**2026-12-11 later pointer:** drafts 14, 20, 21, 22 are now real migrations 306 to 309 (not applied); hidden screens for the receptionist, per-place stock, booking confirm and free times are built; the honest gap list is `docs/LAUNCH_GAPS_RECEPTIONIST_AND_SITES_2026-12.md`.
