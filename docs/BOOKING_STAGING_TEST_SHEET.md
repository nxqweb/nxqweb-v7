# Booking staging test sheet (written 2026-12-14)

**Status: RUN AND PASSED 2026-12-16 (owner, on staging, as the test client "Tier Test Starter").** Steps 1 to 7 all behaved as written (two requests accepted and shown as new; confirm created the appointment; the confirmed time and the overlapping half hour vanished from the public list, including in a private window; decline of the confirmed request asked about the appointment and freed the time again after a reload; decline of the never-confirmed request showed no appointment prompt). One false alarm: a public tab that had not been reloaded still showed the old list. Original note:  Do this only after a site deploy that includes the booking screens (the booking switches in `src/lib/bookingConfig.ts` are on in source but not deployed). Use a test business with fake customers only. Staging is the Free plan with no backups.

Database side is already live on staging (migrations 308, 309, 311, read back 2026-12-14). Only the screens are waiting for a deploy.

## Steps (about 15 minutes, on a phone-sized window too)
1. Open the booking page of a test business and send two booking requests for different times. Expect: both are accepted and show as "new".
2. In the owner Booking screen, press "I'm on it" on request 1, then confirm it. Expect: an appointment appears for that time.
3. On the public page, look at the free times for the same service. Expect: the confirmed time is gone from the list.
4. Try to send a new request for that same confirmed time (use a second browser or a private window). Expect: the plain message "That time is no longer available. Please choose another." and nothing stored.
5. Back in the owner screen, press Decline on the confirmed request. Expect: a prompt saying the confirmed appointment is cancelled too and the time becomes free; after you accept, the appointment disappears and a notice says the time is free.
6. Reload the public page. Expect: the time is offered again.
7. Press Decline on request 2 (never confirmed). Expect: no appointment prompt, request marked declined.
8. Note anything odd with a screenshot: wording, buttons that overlap, a time that looks wrong. Tell Claude; Claude fixes in ONE batched commit.

## Pass rule
All of steps 3, 4, 5 and 6 behave as written. Any miss is a stop: do not turn booking on for a real client until it is fixed and re-tested.

## Not covered here
Customer notifications (the screen says "tell them yourself"), appointment retention (waits for the lawyer, `docs/LAWYER_QUESTIONS.md` question 45), and the AI receptionist.
