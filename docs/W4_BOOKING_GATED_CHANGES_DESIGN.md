# W4 booking: the gated changes that finish "no double booking" (DESIGN ONLY)

Written 2026-12-11. Nothing here is built or applied. It covers only the changes that touch applied migrations or outside services, so each needs an explicit owner approval first (see `CLAUDE.md` gates). The parked drafts it builds on are `docs/drafts/migrations/21_booking_confirmed_appointments.sql` and `22_booking_public_free_times.sql`, both tested locally. Background: `docs/W4_BOOKING_REVIEW.md`. Owner decision D8 stays in force: a business approves requests first; instant booking is later.

## What already works (local only) and what is still missing

Draft 21 lets a business confirm a request into a table where the database itself refuses an overlap for the same person, buffers included. Draft 22 lists free times for visitors. Missing before a business can really use it:

| # | Gap | Why it is gated |
|---|---|---|
| G1 | The request form still accepts a time that is already taken | replaces an applied function (migration 283) |
| G2 | The business's request list cannot show that a request is confirmed | replaces an applied function (migration 283) |
| G3 | Declining or cancelling a request leaves its appointment blocking the time | replaces an applied function (migration 283) |
| G4 | Old appointments are never cleaned up | new scheduled cleanup plus a retention decision |
| G5 | Nothing in the portal or site calls any of this | frontend, but it would call functions that do not exist until the migration is applied |
| G6 | The `btree_gist` extension is unchecked on the hosted plan | outside service |
| G7 | The visitor is not told when a request is confirmed | outside service (email), and not wanted yet |

## G1. The request form refuses a taken time

Change: in `submit_public_booking_request`, after the opening-hours check, refuse the request when its time (plus the service's buffers) overlaps a confirmed appointment on the shared-business resource. The message is the same kind of plain sentence the form already uses ("That time is no longer available. Please choose another."). It reuses exactly the overlap test draft 22 uses, so the list and the form can never disagree.

- It is a courtesy check, not a lock: two visitors can still ask for one time at once, and that is fine because requests are not holds. The database refuses the second confirmation (draft 21).
- It reveals nothing the public busy list does not already show.
- Known small mismatch to test: around a clock change the form measures the end of a slot in wall-clock time while draft 22 leaves out any slot where that differs. So a listed time is always accepted; the form may still accept a few unlisted times, which is harmless.
- Rollback: the migration restores the previous function text from 283. No data changes.

## G2. The request list shows confirmed appointments

Decision to make (technical, my recommendation first):

- **Option A (recommended): show it, do not store it.** `list_my_booking_requests` joins the appointments table and adds `appointment_id`, `is_confirmed` and `blocked_until` fields; the filter gains "confirmed". The request row keeps status `requested` or `needs_review`. The guard from migration 188 (no stored `confirmed` without a launched provider and proof) is left alone, so the protection that stops a fake confirmation stays whole.
- **Option B: teach the 188 guard about manual confirmation** so the request row itself says `confirmed`. Cleaner to read, but it weakens a guard whose whole job is to stop fake confirmations, and it changes a rule written for the future provider path. Not recommended.

## G3. Declining or cancelling a request frees its time

Today `update_my_booking_request` can set a request to `declined` or `cancelled` while its appointment stays confirmed and keeps blocking the time. Recommended: in the same function and the same transaction, cancel the linked confirmed appointment when the request moves to `declined` or `cancelled`. One click for the business, no stuck slot. Moving a request back to `requested` or `needs_review` does not re-confirm anything. Alternative: refuse until the business cancels the appointment first (safer to reason about, more clicks). The business can still cancel an appointment on its own.

Also decided by the same change: erasing a request (`delete_my_booking_request`) keeps the appointment, with its link to the request set to empty. The time stays blocked and no personal data remains attached. This is already tested in draft 21.

## G4. Retention for appointments

Appointments hold times only; once their request is erased they hold no personal data. While linked, they point to a request that is purged after 90 days (existing rule). Proposed: delete appointments that ended more than 90 days ago, in the same scheduled cleanup that purges old requests. This is a product and privacy decision, so it is on the lawyer list as a question about how long a business may keep booking history. Until decided: do nothing, the table stays small.

## G5. Portal and site screens (local work, ships dark)

- Portal: a Confirm button on each request (choose the person if the business has staff), a Cancel button on each confirmed appointment, a confirmed badge in the list. Needs G2.
- Site: show only the free times from draft 22 instead of a free time box. Needs G1 to be consistent.
- Both are built against the new functions behind a switch that is off, with tests that use the local database, and nothing calls them on the live site until the migration is approved and applied.

## G6. Checking `btree_gist` on the hosted plan (owner, read-only, about 2 minutes)

In the Supabase dashboard open Database, then Extensions, search for `btree_gist`. If it is listed (enabled or available), the migration will work. If it is not listed, stop: the whole approach needs another plan (a lock-based check) and I will redesign it. Looking changes nothing. Record the answer in `docs/UNVERIFIED_FACTS.md`.

## G7. Telling the visitor (not now)

Under D8 the business contacts the visitor itself. Automatic confirmation emails need an email provider and its key, which are outside services and secrets (gated, and keys are rotated last). Left for after launch.

## Proposed apply order (when approved, never while you travel)

1. G6 check (read-only look).
2. One migration for draft 21 (new table, three functions), then the read-only validation, then the dry run log shows exactly that migration.
3. One migration for draft 22 (free times) plus G1, G2, G3 together as `create or replace` of the three applied functions.
4. G5 screens go live behind their switch, tried on one test business first.
5. G4 only after the retention answer.

Each step needs its own explicit approval and the usual staging gate. The existing manual staging workflow and its approval click stay the owner's.

## Tests to write with the migration (all local first)

- Form refuses an exact overlap, a one-minute overlap, a time inside a buffer; accepts back-to-back and a different day.
- A time listed by draft 22 is always accepted by the form (already tested for draft 22; extend to the changed form).
- Declining a confirmed request frees the time; cancelling the appointment alone leaves the request as is; moving a request back to new does not confirm anything.
- The list shows `is_confirmed` only for the owner's own requests and never another business's.
- Every change has a planted-bug control, as for drafts 20 to 22.

## Decisions I need from you (when you are ready, none today)

1. G2: Option A (show it, keep the guard) or Option B (change the guard)? My pick: A.
2. G3: auto-cancel the appointment when a request is declined or cancelled (my pick), or require a separate cancel?
3. G4: retention for appointments, which I will also add to `docs/LAWYER_QUESTIONS.md`.
4. G6: whether you will do the two-minute extension look in the dashboard.

**Owner answers 2026-12-11:** G2 Option A (show confirmed without changing the request or the 188 guard) and G3 auto-cancel the appointment when a request is declined or cancelled are SETTLED for the design. G4 (retention) and G6 (the extension look) are still open. Settling the design is not approval to apply anything.
