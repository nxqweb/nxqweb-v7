# Booking: how many people at the same time (design, 2026-12-16)

Status: PROMOTED 2026-12-16 to migration 315 (`supabase/migrations/315_booking_parallel_slots.sql`, regression test and a planted-bug control); the owner card is applied in source. NOT applied to staging, NOT deployed. Owner idea from the staging booking test: a shop with several barbers on shift should not be limited to one booking per time.

## The problem
Booking treats a business as one chair. One confirmed appointment blocks that time for everybody, even if three people are working. (A named staff member already has their own calendar in the database, but the public form has no person picker, so the shared calendar is what visitors see.)

## What draft 28 does
- One new setting on the business: `parallel_slots`, 1 to 20, default 1. Every existing business keeps working exactly as today.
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
