# The free website check (built 2026-12-29, switched OFF)

A visitor types a web address on `/website-check` and gets a short report in plain words: what is fine, what to fix, and how. No account, no AI, no cost per check beyond one function call.
The facts come from `supabase/functions/_shared/website-check.mjs`, the words from `src/lib/websiteCheck.ts`.

## What protects it
- Only the front page of a public website, over a safe connection (https). Names for private networks, bare numbers, ports and logins in the address are refused. The numbers behind the name are looked up first and must all be public, again after every redirect.
- It reads at most 1.5 MB per file, three files, follows four redirects, and stops after 15 seconds.
- Limits: 5 checks an hour and 15 a day per visitor, 10 an hour per checked website, 400 a day for everybody together. When the counters cannot be reached, nothing is opened.
- The address and the report are never saved or logged. The counters hold scrambled codes only.
- It says what it is (`Terium-WebsiteCheck`) and stays out when a site's robots.txt names it.
- The visitor gets our own findings plus the page's title and description, never the page itself.

## What it does not say
Nothing about places in search results, no score, no security verdict. A page drawn by a script is reported as "we couldn't see", not as a fault. Speed is one try from one place.

## Switching it on (each step needs the owner's yes)
1. Migration: draft 91 (clears old counters every hour). The page says the counters are deleted after a few days, which is only true with this.
2. Move this folder to `supabase/functions/check-any-website`, add `entry("check-any-website", false, "website-check")` to `scripts/edge-function-manifest.mjs` and `[functions.check-any-website]` with `verify_jwt = false` to `supabase/config.toml`, flip the "still only a draft" check in `scripts/test-website-check.mjs`, then the functions deploy. It uses `NXQ_LEAD_FINGERPRINT_SALT`, which the contact form already needs.
3. `websiteCheckOn = true` in `src/lib/websiteCheckConfig.ts` and one site publish. The page, the link on the home page, the entry for search engines and the line in the privacy policy appear together.
4. Check three real websites and one made-up address.

To stop it: set the switch back and publish. To stop it at once: remove the function.

Tests: `node scripts/test-website-check.mjs` and the regression test of draft 91.
