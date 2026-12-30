# Draft: google-business (a client's own Google Business Profile)

Finished source that is NOT deployed and NOT in `supabase/functions`. Tested only against a pretend Google (`scripts/test-google-business.mjs`); **never tried on the real one**.

A signed-in client agrees in writing, signs in at Google themselves, picks their business, sees what differs from the details they confirmed on `/client/google`, and presses Send. Autopilot (its own written yes) sends a detail when the client saves it here, but only when Google still shows exactly what matched before. It sends opening hours, phone, website and description. It never sends the name, address or category.

Off by default: without `GOOGLE_BUSINESS_ENABLED=true` every request is answered "off" (503).

## Google's side (owner, by hand; checked 2026-12-22, look again before starting)
Pages: https://developers.google.com/my-business/content/prereqs and https://developers.google.com/my-business/content/basic-setup
1. **Our own Business Profile.** Google only gives API access to somebody who manages a verified profile that has been active for 60 days or more, for a business with a website. This is the slow step, so start it first.
2. **A Google Cloud project** used only for this. Write down its project number.
3. **Ask for access**: the Business Profile API contact form, choice "Application for Basic API Access", sent from an email that is an owner or manager on the profile in step 1. Google's FAQ says up to 14 days. Approved shows as a limit of 300 requests a minute in the Cloud console; not approved shows as 0.
4. **Switch on the APIs.** This function uses two: Business Profile Account Management and Business Profile Business Information.
5. **Sign-in screen**: app name, support email, home page, privacy policy, and the one permission `https://www.googleapis.com/auth/business.manage`. While it is in "Testing", only listed test people can sign in (100 at most) and each sign-in stops working after 7 days. Real clients need it published, and Google may ask for a review; the console says which.
6. **A web client**: allowed return address = the portal's address plus `/client/google`, exactly.

## Settings (function secrets, typed by the owner, never in chat or source)
| Name | What |
|---|---|
| `GOOGLE_BUSINESS_ENABLED` | `true` turns it on |
| `GOOGLE_BUSINESS_CLIENT_ID` | from step 6 |
| `GOOGLE_BUSINESS_CLIENT_SECRET` | from step 6 |
| `GOOGLE_BUSINESS_RETURN_URL` | the same return address as in step 6 |

## Adopting (every step is gated)
1. Apply draft 44, then patch 44 (useful on its own, no Google approval needed). Apply draft 45 later, on its own.
2. Copy this folder to `supabase/functions/google-business/`, add `entry("google-business", false, ...)` to `scripts/edge-function-manifest.mjs` and `[functions.google-business]` with `verify_jwt = false` to `supabase/config.toml` (it checks the sign-in itself, like `store-card-account`), flip the "still only a draft" check in its test, run CI parity, deploy the functions.
3. Set the four settings, then test with our own profile first: connect, compare, send one detail, look on Google, autopilot, disconnect.
4. Patch 45 and a site deploy show the card to clients.

## Rules that must stay true
- Written yes before connecting and again before autopilot. The words are versioned in `src/lib/googleProfile.ts` and `core.ts`; changing them means a new version in both.
- No Google content is stored (only the location number and fingerprints), so Google's 30-day limit on keeping its data does not come up.
- The client is told about every automatic change at once. Google asks for this within 48 hours.
- When Google suggests its own edit, nothing is sent; the client answers it at Google.

## Known limits
- No daily check. Autopilot runs when the client saves their details. A change somebody makes at Google is noticed when the client opens the page. A daily check needs a scheduled job (its own approval).
- One Google location per client.
- Holiday hours, photos, posts and answering reviews are not covered.
