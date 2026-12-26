# W4 review: can the booking system double book? (read 2026-12-10; review and design only, nothing changed)

Read: migrations `188_guarded_product_family_blueprints_and_booking_scaffold.sql` and `283_booking_requests.sql`, `scripts/test-booking.mjs`, `scripts/test-booking-time.mjs` and the local-database test `scripts/sql/local-full-schema/regression/283_booking_requests.test.sql` (listed only, not re-run here). Booking is NOT live. Where this says "no", I looked for it and did not find it.

## 1. What it is today: request-only
A visitor submits a REQUEST for a service and a time (`submit_public_booking_request`). The row is stored as `requested`. The business can mark it new, in progress, declined or cancelled (`update_my_booking_request`). It can NOT mark it confirmed from the portal: the confirmed, completed and no-show states are blocked by a database rule unless the workspace is launched in provider-confirmed mode and carries provider evidence (migration 188, `guard_booking_appointment_request`). The pages promise "request only" and a test pins that promise.

## 2. So can it double book? The honest answer
- **It can never confirm two appointments at once, because it can confirm none.** That is by design for v1, and it is the only reason the answer is "no" today.
- **It does NOT stop two visitors requesting the same time.** There is no check against other requests or any booked time: no overlap rule, no exclusion constraint (`btree_gist` is not used anywhere), no taken-slot list. Both requests stay `requested` and the business must sort it out by hand.
- **Opening hours ARE checked** (weekly hours, in the business's own time zone, on a 5-minute mark, inside lead-time and advance limits) and **repeat submissions are handled** (same key and details never creates a second row; a lock per business serializes submissions). Those are good, and they are not the same as conflict checking.
- **Staff and rooms are not part of the check.** Requests are saved without a staff member, and hours are read only for rules with no staff member. A business with two stylists cannot express "two people at 10:00 is fine, three is not".
- **Time zones and clock changes:** the local-time math exists and has its own test file; the draft test list in migration 188 names `timezone_dst` and `double_booking` as planned scenarios, which tells me they were planned, not that double booking is tested. I did not find a test that attempts to book the same slot twice.

## 3. What "nothing ever double booked" needs (design, v2)
1. **A real confirmed state the business controls.** Today confirmed needs provider evidence. Add a business-controlled confirmation (portal button) that moves `requested` to `confirmed` through one function, so the database sees every confirmation.
2. **A database rule, not just code:** an exclusion constraint on confirmed rows so two overlapping confirmed appointments for the same resource cannot exist, even if two people click at the same instant. Needs the `btree_gist` extension (check it is available and allowed on the hosting plan before promising; unverified).
   Sketch: `exclude using gist (workspace_id with =, resource_key with =, tstzrange(requested_start_at, requested_end_at, '[)') with &&) where (status = 'confirmed')`.
3. **A resource:** a staff member or room, so "same resource" means something. Reuse `booking_staff_profiles`. A service may need one resource, or any free resource of a group.
4. **Show only free times to visitors.** A function that lists open start times for a service (hours minus confirmed appointments minus buffers), so the visitor cannot even pick a taken slot. Requests for a time that was free when picked but is taken by confirmation time are refused with a clear message.
5. **Buffers and changes:** buffer minutes before and after a service; cancelling frees the slot; rescheduling is cancel plus new confirmation in one step.
6. **Time zones:** store the instant (timestamptz) and the business time zone, never local text; test the two clock-change days of a year for the business's zone.
7. **Reminders and no-shows** are separate (reminders need the email provider and keys).

## 4. Tests v2 must have (written before the SQL)
Two simultaneous confirmations of one slot (one wins, one is refused); back-to-back appointments (end equals next start is allowed); overlap by one minute (refused); different staff at the same time (allowed); cancelled frees the slot; clock-change days; a visitor never sees a taken time; a client cannot confirm into another client's workspace. Plus a planted-bug control per rule, like draft 20.

## 5. Gated and open
Any new migration, the `btree_gist` check on the hosting plan (works on local Postgres 16; hosted plan still unchecked, see `UNVERIFIED_FACTS.md`), the portal confirmation button and the public slot list are gated. Whether to offer instant booking (no business approval) or approval-first is a product decision (D8, new): approval-first is safer and is what v1 already is; instant booking needs the free-time list and the constraint to be trustworthy first.
