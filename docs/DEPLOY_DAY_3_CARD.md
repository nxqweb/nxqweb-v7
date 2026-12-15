# Deploy day 3 card (written 2026-12-14)

**Status 2026-12-14: Step 1 DONE (run #325); Step 2 DONE (build `c6e83db5` published 4:00 PM, builds OFF); Step 3 (booking test) not run yet.** This card replaces the stale parts of `docs/DEPLOY_DAY_PLAN.md` (that plan's phases for migrations 301/302, the patches and the dispatcher are already done; see the deploy log in `docs/ONE_SITE_DEPLOY_RUNBOOK.md`). Every step that touches Supabase, GitHub workflows or Netlify is the owner's approval; Claude never clicks Approve.

Verified 2026-12-14: branch tip equals origin; no migrations pending (staging through 311); the preflight passes; 3 commits touched `supabase/functions` since the last functions deploy (run #316, commit `30a90494`), and `site-options.mjs` is imported by `prepare-build-plan` and `build-business-website`, so the functions deploy IS needed.

## Step 1: functions deploy (0 Netlify credits, about 5 minutes)
| Field | Value |
|---|---|
| Use workflow from | `safe/checkpoint-autonomy-wave35-sales` (never `main`) |
| Choose validation or explicit runtime mutation | `deploy_functions` |
| Confirmation | `APPLY-NXQ-SUPABASE-STAGING` (typed by hand, no trailing space) |
Then: Review deployments, `nxq-staging`, Approve and deploy (owner only). Claude reads the log: coverage check passes, 45 functions deployed, no error. Rollback: a revert commit plus another `deploy_functions` run.

**Step 1 result:** run #325 (`deploy_functions`, commit `95746a83`) succeeded; log read: 45 of 45 functions deployed, coverage check passed (manifest covers all 45), only `build-business-website` and `prepare-build-plan` actually changed (the other 43 said "No change found"), no error.

## Step 2: site deploy (about 15 credits)
Follow `docs/ONE_SITE_DEPLOY_RUNBOOK.md`: owner turns Netlify builds ON, Claude pushes ONE trigger commit, owner publishes the green deploy, owner turns builds OFF and says "builds stopped". Read the credit number from the dashboard before and after (it lags) and write it in the runbook's deploy log. Stop if it reads under 15.
What becomes visible: the booking screens (confirm, decline frees the time, public free times). The language switcher, My places and receptionist screens stay hidden behind their switches.

## Step 3: booking test (about 15 minutes)
Run `docs/BOOKING_STAGING_TEST_SHEET.md` with a test business and fake customers only.

## Stop conditions
A log shows an error or refusal; the coverage check fails; credits under 15; any booking test step 3, 4, 5 or 6 misses. Do not turn booking on for a real client until it is fixed and re-tested.

## Launch blocker found during step 3 (2026-12-14)
Booking is open to every client (one global switch, no per-client product check, in the screens or the database functions). Fine for staging test clients only; per-client product gating is a blocker before any real client. Decision G1 in `docs/OWNER_DECISIONS_2026-12.md`.
