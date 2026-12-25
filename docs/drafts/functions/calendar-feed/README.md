# Draft: private calendar link

NOT deployed and NOT in `supabase/functions`. Lets a business follow its appointments in Apple Calendar, Google Calendar or Outlook with one private link. One way only: the calendar app reads, it never writes back.

- `core.ts`: builds the calendar file. `index.ts`: the thin handler. Test: `node scripts/test-receptionist-tab.mjs`.
- Database side: draft 60 (`client_new_my_calendar_link`, `client_end_my_calendar_link`, `nxq_calendar_feed`). Only a fingerprint of the link is stored. A new link ends the old one.
- The file holds times and service names. Blocked time is shown as "Busy". Never a customer's name, number, email or note.
- Calendar apps choose how often they look (often once an hour, Google can take up to a day), so the page never promises "instant".

## Adopting (each step needs the owner's go)
1. Draft 60 applied.
2. Copy this folder to `supabase/functions/calendar-feed/`, add the manifest entry and `[functions.calendar-feed]` with `verify_jwt = false` (a calendar app cannot sign in; the secret is in the address).
3. Guarded functions deploy, then give its address as `calendarFeedUrl` in `src/lib/receptionistConfig.ts`.
