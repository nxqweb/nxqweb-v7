# Booking time picker sketch (2026-12-11)

A standalone page, not connected to the live site, any data or any server. Open `index.html` in a browser. Everything (the salon, the services, the already-taken times) is invented and lives only in the page.

It shows what a visitor would see on a business's public booking page: choose a service, choose a day (days that are closed or fully booked are greyed and labelled), choose a time from the free times (grouped into morning and afternoon), give a name and an email or phone, and send a request. It says "request sent" and "nothing is booked yet", because booking stays approval-first (owner decision D8).

The free times follow the rules of the parked draft `docs/drafts/migrations/22_booking_public_free_times.sql`: the business's opening hours, a notice time, 15-minute steps, and nothing that collides with an already confirmed appointment including its buffer minutes (so a Colour with 15 minutes before and 30 after leaves fewer free starts next to another booking than a Haircut does). The form checks follow the real request form's rules (name 2 to 120 characters without angle brackets, an email or a phone, valid formats).

The tick box at the bottom is a sketch control: it pretends someone else just took your chosen time, so you can see the refusal the request form would give once the gated change to it is approved (`docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`, G1): "That time is no longer available. Please choose another."

Simplifications: the sketch uses the browser's own clock for "today" and does not do time zone math (the real list does it in the business's time zone, including clock changes). It has no spam protection field (the real form has a hidden one and rate limits).

Open questions for the owner: whether to show only the first few times with a "show more" link on busy days; whether a visitor may pick a person (not until staff booking exists); whether to ask for a note ("anything we should know?").

Checked 2026-12-11 in a real browser (900 px, 390 px phone, dark mode): no console errors, no sideways scroll on the phone; closed days (Sunday) and fully booked days are disabled and labelled; the free-time counts match hand-worked examples (a Haircut right after a taken hour starts at the next free quarter; a Colour needs its 15 minutes before and 30 after to be clear); the pretend-taken path shows the refusal; validation messages work for name, email, phone and the email-or-phone rule; a phone-only request goes through. Not checked on a real phone or with a screen reader.

Also checked right-to-left and by keyboard on 2026-12-11: nothing overflows, every control has a name, Tab reaches everything and never gets stuck.
