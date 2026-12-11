# Booking calendar sketch (2026-12-11)

A standalone page, not connected to the live portal, any data or any server. Open `index.html` in a browser. All names and times are invented and live only in the page.

It shows how a business could confirm booking requests and see its week: a list of new requests, a choice of who the appointment is with (or the whole shop), a week grid with one column per person, hatched buffer time, and a cancel button on each appointment. Trying to confirm a time that collides for the same person shows the same plain refusal the database draft gives ("That time is already taken..."); back-to-back is allowed; cancelling frees the time. On a phone-width screen the grid shows one day at a time.

The rules are the ones in the parked draft `docs/drafts/migrations/21_booking_confirmed_appointments.sql`; the real screen would call its confirm and cancel functions, which do not exist on any live project until the gated migration is approved and applied (`docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`).

Open questions for the owner: whether the first version needs the people choice at all (a one-person business only needs "the shop"); whether the week should start on Monday or Sunday per region; whether declined requests should stay visible for a few days.

Checked 2026-12-11 in a real browser (desktop, 390 px phone, dark mode): no console errors, no sideways scroll on the phone; confirming a collision shows the refusal, choosing another person works, a buffered service shows hatched busy time, back-to-back is accepted, cancelling frees the time. Not yet checked on a real phone or with a screen reader.

Also checked right-to-left and by keyboard on 2026-12-11: nothing overflows, every control has a name, Tab reaches everything and never gets stuck.
