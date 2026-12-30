# Overnight report, 2026-12-17 (plain English)

How to read the three labels used below:

- **LIVE** = real on the staging site or database right now.
- **SOURCE ONLY** = written, tested and saved in the repository, but not on the staging site until the next site deploy.
- **PARKED** = a draft that is NOT a real database change yet and NOT in the app. Nothing here can run anywhere until you say yes.

For overall launch status, see the "Canonical launch checklist" at the top of `docs/NXQ_RUNTIME_HANDOFF.md`. This report does not replace it and does not give a new percentage.

## 1. What is LIVE

- **People at the same time** (database migrations 315 and 316, both applied). A business sets how many people can be booked for one time, from 1 to 200. Open requests count, not just confirmed ones, so a time with 2 places stops being offered after 2 requests. Your own re-test passed.
- **Booking page and portal** (site deploy days 5 and 6): the "People at the same time" card, the Today page, and the portal "Find anything" box with the first "Needs you" line (new appointment requests).

## 2. SOURCE ONLY (built, pushed, not on the site yet)

- **Friendlier full-time message** on the public booking page: "That time was just taken. Please choose another time." The page also clears the pick and re-reads the free times. (Before, the visitor saw a generic "could not send" error.)
- **More "Needs you" lines** on the portal home, in a fixed order: new appointment requests, orders waiting for payment, new leads, new customer requests. Test orders, paid orders and cancelled orders never count. If one read fails, only that line disappears.
- Pure helper rules for the three parked features below (names, codes, emails, error wording), each with offline tests.

## 3. PARKED (needs your yes before anything happens)

| # | Feature | What it does for people | State |
|---|---|---|---|
| 30 | **Staff list, step 1** | The owner adds, renames and pauses names ("Your people" card). Visitors see nothing new yet. | Draft migration plus screen patch, local tests pass |
| 31 | **Manage my booking** | A visitor looks up their own request with the request code plus their email, and can cancel it. A wrong code, wrong email or wrong business all get the same "not found" answer. The business is NOT messaged. | Draft migration plus screen patch, local tests pass |
| 32 | **Staff list, step 2: pick a person** | The visitor can choose a person or "Anyone". The free times and the request follow the person. A person cannot be double-booked. The shared same-time number still caps the total. | Draft migration plus screen patch, local tests pass |

Order matters: 30 first, then 31, then 32 (32 needs 30's names). The screen patches are applied in that same order.

How each was proven (all on a local stand-in database, not on staging): a sidecar test per draft, then planted-bug checks (deliberately break the draft one way at a time and demand the test goes red). Results: draft 30, 4 of 4 caught; draft 31, 8 of 8; draft 32, 10 of 12 (the other two cannot show in a single-session test: a simultaneous-click lock, and a check the existing function repeats anyway). The full local database harness is at 92 of 92.

## 4. Honest limits

- Nothing parked has been seen in a browser. They are checked by compile, lint and source tests, and the database parts by the local harness.
- Per-person opening hours do not exist yet. A person uses the business hours.
- "Move my booking" is "cancel, then ask again" on purpose (keeps the approval-first rule).
- Cancelling a booking does not message the business. They see it the next time they look.
- Site deploys are limited by remaining Netlify credits (about one deploy's worth, and they expire in December). Do not plan another deploy without checking the credit balance first.

## 5. What is left, in the order I would do it

1. **Decide on drafts 30, 31, 32** (yes to promote, one at a time or together). Each needs the read-only dry run, then the guarded apply with your Approve click.
2. **One site deploy** to ship everything SOURCE ONLY plus whichever screen patches you approve, once credits are confirmed.
3. **Per-person hours** (Maria works Tue to Sat) as its own draft.
4. **Staff clock-in** that sets the same-time number automatically (needs its own design; time records may need the lawyer).
5. The open decisions in `docs/PRODUCT_SCENARIOS_AND_ROADMAP_2026-12.md` section 7 (portal layout tabs, logos, retention, export-my-site, the spending hold).

## 6. Rules I kept

No workflow files, no database apply, no deploy, no Netlify or Supabase action, no secrets, no force-push. Everything is on the safe branch, and the CI-parity run passed ("All 74 CI commands passed") before every push.
