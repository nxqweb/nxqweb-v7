# Supabase's new kind of keys (written 2026-12-27)

Supabase is replacing the two keys every project has: `anon` becomes a **publishable** key, `service_role` becomes a **secret** key. Their page says the old pair goes away in **early 2027**, without a day ([their guide](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys), read 2026-12-27). Both kinds work next to each other, so nothing has to happen in one evening.

**State:** the code is ready for both kinds. Nothing is deployed, and no new key was made or looked at. The switch below was never tried on the real project.

## What the code does
- Every function asks one file for its key: `supabase/functions/_shared/database-keys.ts`. It takes the new key when there is one, otherwise the old one. `scripts/test-database-keys.mjs` fails when a function reads a key by itself.
- Supabase puts the new keys into the functions by itself (`SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS`). Nobody types them there. Keep the name `default` for both.
- The new kind is not a login token. Where our code makes a plain web request (nightly backup, `netlify/edge-functions/public-words.ts`), it sends the new kind in `apikey` only.
- Not touched by the switch: people's logins (this project already signs them with the newer method, checked from outside 2026-12-27), the database's timers (they use our own worker token), GitHub runs (their own access token), Stripe webhooks.

## The switch, in this order (each step needs the owner)
1. **Functions deploy** with this code. First, so that everything can use both kinds. Check: run is green, provider health is fine.
2. **Make the new keys:** Supabase dashboard, Settings, API Keys, "Create new API keys" (if they are there already, nothing to do). The functions start using the secret key from now on. Check: log in, open a client's file, look at the Exception Center for new failed jobs.
3. **The website's public key:** put the publishable key in Netlify as `VITE_SUPABASE_ANON_KEY` (same name, new value), then publish the site. Check: log in, open a store and a booking page.
4. **The key client sites get:** put the same publishable key in the Supabase function secret `PUBLIC_SUPABASE_ANON_KEY`. Sites that were set up earlier keep the old value in their own Netlify settings; change it there too.
5. **Wait a few days,** so that nobody still has the old page open.
6. **Switch the old pair off** in the same dashboard page. It can be switched on again there if something was missed, so do it on a day when somebody can look.

Going back: before step 6, put the old value back in Netlify and publish. For the functions, a deploy of the earlier version goes back to the old pair.

One small effect: the store checkout uses the server key to scramble visitor addresses for its limits, so those counters start at zero once after step 2.

A separate live copy (step 20 of the launch list) starts with the new keys only: skip steps 5 and 6 there, and use the publishable key from the first day.

## One client for all server functions

Every server function makes its database client with `createClient` from `supabase/functions/_shared/database-client.ts`, never straight from the library. It asks again, up to twice, when the database says a login is "not valid yet": the hosted service hands out a fresh login that its own database is a second too early for (about 4 of 100 worker calls on staging, 2026-12-30). Anything else is never sent twice. The website does the same (`src/lib/supabaseClient.ts`).

A client that carries the caller's login may read, but not save: the tables of a launch take writes from the server only. Save with a second client that has just the server key, after checking who is asking. `scripts/test-database-keys.mjs` fails when a function forgets that.
