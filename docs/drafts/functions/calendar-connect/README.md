# Draft: connect the calendar a client already uses

Finished, tested source that is NOT deployed and NOT in `supabase/functions`. It has never talked to a real calendar. It fills the client's own Terium calendar with "busy" times, so the receptionist
and the booking page do not offer a time that is taken somewhere else.

## Two ways, the client picks
| Way | What the client does | What we need |
|---|---|---|
| Private calendar link (Google, Apple, Outlook) | Copies one link out of their calendar and pastes it | Nothing: no key, no account |
| Sign in with Google | Presses one button and says yes at Google | A free Google Cloud project with two keys |

The link way only reads. Signing in at Google also writes the appointments from Terium into one calendar of its own ("Terium bookings"), and looks fresher: a link can lag hours behind, up to about a day.

## Rules it keeps (checked 2026-12-27 against Google's page for apps that use AI)
- **Plain code syncs, the AI never does.** The assistant on the phone is not told what is in the calendar, not even that a time is taken; our database marks such a wish "time taken" afterwards.
- **Only busy times are kept**, never a title, a guest, a place or a note. The link and the Google sign-in lie in the vault and are never logged or shown again.
- Disconnecting removes the busy times, the link and the sign-in at once, and takes the permission back at Google.
- Only addresses of the three calendar companies are opened, over https; every redirect is checked again (`links.ts`). Files over 6 MB are refused.
- The client agrees to a short text first; its version is saved (`AGREED_VERSION`).

## Files
| File | Purpose |
|---|---|
| `links.ts` | Which links are allowed, and which redirects |
| `busy.ts` | Calendar file to busy times: repeats, exceptions, time zones, whole days |
| `google.ts` | Google sign-in, busy times and our own calendar there |
| `core.ts` | All the rules, pure; every outside call is passed in |
| `index.ts` | The thin handler. 503 unless `CALENDAR_CONNECT_ENABLED` is `true` |
| `docs/drafts/migrations/84_connected_calendars.sql` (+ `.test.sql`) | Connections, sign-ins on their way and what was already sent |

Tests: `npm run test:calendar-connect` (made-up calendars and made-up Google answers), and the database part in `npm run test:local-full-schema`.

## Adopting (every step is gated: needs the owner's explicit go in chat)
1. Draft 60, then draft 84, each as its own migration.
2. Copy this folder to `supabase/functions/calendar-connect/`, manifest entry, `[functions.calendar-connect]` with `verify_jwt = false` (it checks the sign-in itself, and the timer has no user), move `ical.js` to the versions the functions use, `npm run test:ci-parity`, guarded deploy.
3. Settings (owner, by hand): `CALENDAR_CONNECT_ENABLED` = `true`, `CALENDAR_CONNECT_PORTAL_URL` = the address of the client portal.
4. In `src/lib/receptionistConfig.ts`: `calendarConnect: { googleSignIn: false }`, then a site publish. Links work from here on.
5. A timer that calls the function every 15 minutes with the worker token: its own small migration, the same way as the other timers.
6. Google sign-in, any time later: a Google Cloud project, switch on the Calendar API, a consent screen with the two permissions in `google.ts`, a web client whose return address is the portal address plus
   `/client/receptionist`, then `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET`, and `googleSignIn: true` with a publish.

## What only a real try can prove
- That each company's private link looks the way its help page says, and how far behind it is. A work account may have links switched off.
- Whether Google wants to check the app for these two permissions (its console shows that) and how long that takes. While the project is in "Testing", sign-ins may run out after about 7 days.
- That an Apple link opens from our server. Tell the client: whoever has an Apple calendar link sees the whole calendar.
