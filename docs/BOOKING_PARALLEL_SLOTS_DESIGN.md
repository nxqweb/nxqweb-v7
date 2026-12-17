# Booking: how many people at the same time (design, 2026-12-16)

Status: PROMOTED 2026-12-16 to migration 315 (`supabase/migrations/315_booking_parallel_slots.sql`, regression test and a planted-bug control); the owner card is applied in source. NOT applied to staging, NOT deployed. Owner idea from the staging booking test: a shop with several barbers on shift should not be limited to one booking per time.

## The problem
Booking treats a business as one chair. One confirmed appointment blocks that time for everybody, even if three people are working. (A named staff member already has their own calendar in the database, but the public form has no person picker, so the shared calendar is what visitors see.)

## What draft 28 does
- One new setting on the business: `parallel_slots`, 1 to 20 (migration 315; draft 29 raises it to 200), default 1. Every existing business keeps working exactly as today.
- The shared calendar becomes that many "places" (lanes). Place 1 is the existing calendar; places 2 and up are derived ids, so the existing database rule "two appointments on one calendar can never overlap" still protects every place.
- Confirming puts the appointment in the first free place. If every place is taken the database says so in plain words.
- The free-times list and the request form call a time free while at least one place is free. The public "busy" list shows only the ranges where every place is taken.
- The owner reads and sets the number with two signed-in-only functions. Lowering it is refused while an upcoming confirmed appointment sits in a place that would disappear.
- A named staff member keeps one calendar, as before.

## What it does not do (yet)
- The owner screen field is in source (`src/components/BookingParallelSlots.tsx`), shown only when the gateway offers it; it needs the migration applied and a site deploy to work.
- No staff list, no "pick a person", no clock-in. The owner's clock-in idea sits on top of this setting: clocking in and out would change the number automatically. That needs its own design, and staff time records may need the lawyer.
- Group classes with several seats per service (the `capacity` column) are still refused by confirm, as before.

## Risk and rollout
- It replaces four functions that are already applied on staging (confirm, busy list, free times, request form). Everything else in them is the original text. Applying is gated: read-only validation, the confirmation phrase, the owner's Approve click.
- Rollback: re-create the four functions from migrations 308, 309 and 311, cancel any appointment that sits in place 2 or higher, then drop the column and the new functions.
- Test proof: the sidecar test covers the default (nothing changes), setting and refusing numbers, a second person landing in a second place, the third being refused, cancel then reuse, overlapping times and the exact busy range, lowering refused while a place is in use, a named person unaffected, and privileges. The control breaks 14 rules one at a time and demands the test goes red.

## Follow-up from the owner's staging test (2026-12-17): draft 29

The owner applied 315 and tested it with two places: confirming worked, but four customers could still SEND a request for the same hour, because only confirmed appointments used up a place. The owner expected the public page to stop at the number. Draft 29 was promoted on 2026-12-17 to migration 316 (`supabase/migrations/316_booking_pending_requests_count.sql`, NOT applied) and changes that:

- A place is used by a confirmed appointment OR by an open request (New or In progress) that has not been confirmed. A confirmed request counts once (as its appointment). Declined, cancelled and deleted requests use no place.
- A time stays on the free list, and the form accepts it, only while the busiest moment inside that time (service buffers included) is below the number. Two requests at 10:00 and 11:00 never count as two at once.
- This applies to every business, including those with one place: an open request now holds its time until the owner answers. That ends "two people ask for the same time and the owner picks" for everyone. **DECIDED 2026-12-17: option A, apply to everyone** (B, only above one place, and C, leave unlimited, were the alternatives).
- The number can be 1 to 200 (was 1 to 20). 200 is a technical ceiling, not a rule about the business; it can be raised later if a client needs it.
- Done at promotion: the older regression tests 309, 311 and 315 were updated to the new rule (283 and 308 needed no change). A request that was ever confirmed never counts as open, so cancelling a confirmed appointment frees the time. Still to do: the public page copy could say a time can fill up with requests.
