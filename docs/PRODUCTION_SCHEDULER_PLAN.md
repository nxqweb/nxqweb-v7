# What wakes the background workers, and what production needs (plan only, written 2026-12-03)

Audit findings F4 (every "automatic" promise rests on a staging-only scheduler) and F9 (two workers are never woken at all), see `docs/TIER_PROMISE_AUDIT_2026-12.md`.
**Plan only: nothing in this document is built, applied, deployed or switched on, except a guard test and one parked patch (section 8). Production scheduling is NOT live.**

## 1. Why it matters
Background work in NXQX is done by Edge functions ("lanes") that claim queued jobs. A function only runs when something calls it. If nothing calls a lane, its queue just grows and the client sees a feature that never finishes.

| Lane (function) | What stops if it is not woken |
|---|---|
| `provision-project-infrastructure`, `prepare-build-plan`, `build-business-website`, `promote-business-production` | A new client's website never gets set up, planned, built or published |
| `build-business-seo-artifacts`, `reconcile-domain` | Sitemap and domain connection stop being kept up to date |
| `scan-client-file` | Every uploaded file (including a client's logo and background) stays "being checked" and never goes on a site |
| `classify-business-change-request` | A client's change request is never sorted for the owner |
| `apply-business-change-request` (**not woken today, F9**) | Low-risk structured changes (phone, email, about text, add or remove services) are queued and never applied |
| `build-business-location-pages` (**not woken today, F9**) | Enterprise multi-location pages never refresh |
| `run-website-maintenance` | The automatic monthly report and maintenance never run |
| `dispatch-notifications` | Emails and notices are never sent |
| `process-data-subject-request` | Privacy requests are never processed |
| `check-provider-health`, `run-backup-restore-drill` | Health and backup checks go stale, and the launch readiness checks that read them drop |
| `provision-storefront` | A new store is never set up |

## 2. What exists today (verified in the repo 2026-12-03)
- **The Edge lanes are woken by one GitHub Actions schedule**, "NXQ Staging Worker Dispatcher" (`.github/workflows/runtime-worker-dispatch.yml`), every 5 minutes. It uses the `nxq-staging` environment's secrets, so it is a STAGING tool. Per run it makes **43 wake calls** across 16 lanes (4 lanes five times, one three times, nine twice, two once). The last two lanes (`apply-business-change-request`, `build-business-location-pages`) were added 2026-12-02 when the owner approved the dispatcher patch; before that it was 40 calls across 14 lanes. That is 480 calls an hour.
- **The database has its own small job**, `nxq-automation-worker-every-5-minutes` (`pg_cron`), which runs only the "backend" kind of job inside the database (migration 097 and 118). It does not wake any Edge function.
- **The manual "dispatch workers" action** wakes only four lanes (project, plan, build, promote). It is a hand tool, not a schedule.
- The runtime handoff records that the scheduled run on `main` fails today and the owner wakes workers by hand. UPDATE 2026-12-07: the cause is confirmed (the `nxq-staging` environment rejects `main`) and, by owner decision, the broken `schedule:` line was REMOVED from the workflow; it is now manual-only.
- **Two worker-capable functions are woken by nothing** (F9): `apply-business-change-request` and `build-business-location-pages`. A database trigger queues jobs for both (migrations 221 and 132/256). It is possible that something outside the repo (a Supabase dashboard setting) wakes them; the owner should confirm there is none.
- Most wake calls will find an empty queue. That is wasted work, and it matters because Edge function invocations are a metered resource on a plan (see section 7).

## 3. What production needs
1. A schedule that does not depend on a repository's activity or on a best-effort queue, and that uses PRODUCTION secrets that never sit in the staging environment.
2. Every worker-capable function either woken or deliberately exempt (the guard test in section 8 enforces this from now on).
3. A visible alarm: if no worker has checked in for a while, the owner is told before a client notices. (Workers already record heartbeats and the launch readiness checks read them.)
4. Cheap when idle: wake a lane when there is work for it, and run housekeeping lanes (maintenance, health, backup) on their own slower rhythm.
5. A single place to switch it off (a kill switch) that does not need a deploy.

## 4. Options (a decision for the owner; none is set up)
| | Option A: keep GitHub Actions, add a production copy | Option B: schedule inside the database (recommended) | Option C: an outside cron service |
|---|---|---|---|
| Idea | Same workflow for the production environment, plus the two missing lanes | `pg_cron` calls the Edge functions through the database's own HTTP extension; the worker token lives in the project's secret vault; a small function first asks "which lanes have queued work?" | A hosted cron service calls ONE dispatcher function every few minutes |
| New things to set up | A production environment and its secrets in GitHub | Enable the HTTP extension and the vault in the production project; one migration | A vendor account, a key, a monitor |
| Timing | Best effort (GitHub may delay or skip scheduled runs, and pauses schedules on repositories with no recent activity: verify the current rule) | Precise to the minute; lives with the data | Depends on the vendor |
| Idle cost | Wakes everything every time unless the workflow is rewritten | Can skip lanes with nothing queued | Same as the dispatcher function |
| Main risks | Silent stalls; secrets in GitHub; repo activity dependency | The extensions' availability and limits on the chosen plan must be confirmed; debugging is through `cron.job_run_details` | Another vendor, another bill, another thing to monitor |
**Recommendation:** B for production, keeping A as the staging tool, once the HTTP extension and vault are confirmed available on the production plan. Add the alarm and the kill switch in the same step.

## 5. The shape of B (design only)
1. A table of lanes (name, minimum gap between calls, "housekeeping" or "queue") owned by the owner, and one database function that returns the lanes that are due: queue lanes with queued jobs of their kinds (the job types each lane claims are in the functions' own code), housekeeping lanes on their own timer.
2. One `pg_cron` entry every minute calls that function and posts one request per due lane, with the worker token read from the vault. No secret is ever stored in the job text.
3. A global switch row (off by default for production until launch) and a per-lane switch.
4. Every call and its answer is recorded in a short log table (status only, no payloads) that the owner's exception center reads; a lane with queued jobs older than N minutes raises an item.

## 6. Rollout (every step is gated and needs the owner's explicit go)
1. Owner decision on the option. 2. Confirm the extension, vault and invocation limits for the production plan from the provider's current documentation (not from memory). 3. Draft migration and its tests (parked first, like every database change). 4. Staging proof: run B beside A for a week, compare. 5. Production project created with backups (already a launch gate). 6. Secrets entered by the owner by hand. 7. Alarm tested by switching a lane off on purpose. 8. Only then turn production scheduling on. Rollback: the global switch.

## 7. Unverified facts (read the provider's current documentation before relying on any of these)
- Whether the HTTP extension and the vault are available, and their limits, on the plan the production project will use.
- The monthly Edge function invocation allowance on that plan. For scale: 43 calls every 5 minutes is about 371,520 calls a month (it was 40 calls, about 345,600 a month, before the two lanes were added on 2026-12-02), before any real traffic. That is why "wake only what has work" matters.
- GitHub's current rules for scheduled workflows (delays, and pausing on inactive repositories).

## 8. What is built now
- `scripts/test-dispatch-lanes.mjs` (in CI): reads the dispatcher and the function manifest and demands that every worker-capable function is a lane, exempt with a written reason, or a known gap. A new unscheduled worker turns it red. The two known gaps are listed in it with their reasons.
- Adopted 2026-12-02 (owner approval, deploy day 2 D3 = A): the two lines that add the two formerly missing lanes to the STAGING dispatcher; the patch file was removed. Run the dispatcher manually once to prove them.
- Nothing else. The production scheduler itself is NOT live and NOT built.

## 9. Owner decisions
1. Approve the two-line staging patch (this alone makes change requests and Enterprise location pages work on staging).
2. Choose the production option (A, B or C; recommended B).
3. Confirm there is no dashboard-side scheduler already waking `apply-business-change-request` or `build-business-location-pages`.
4. Confirm how `prepare-commerce-reference-build-context` is meant to be triggered (it has no queue; the guard test lists it as exempt until then).

## 9. Update 2026-12-04: option B chosen; database half drafted (parked)
The owner chose option B. Draft migration `17_scheduler_lanes` (docs/drafts/migrations) holds the lane table, an OFF-by-default switch, a status-only call log, the "due lanes" function and an owner kill switch, with a DB test and a break-it control. Still NOT written, each a gated step: confirm the HTTP extension, the vault and the invocation allowance on the production plan from the provider's current documentation; the pg_cron entry and the HTTP calls; the worker token in the vault; a staging proof of B beside the dispatcher; the exception-center alarm for lanes with old queued jobs.

## 10. Update 2026-12-08: the go-live order, tied to the database decision (plan only; nothing here is applied)
Owner decision 2026-12-08: the current Supabase project becomes production once paid (database Option C). That sets the order, because a scheduler must never wake workers against test data:
1. Paid plan on the project; confirm backups from the provider's current documentation (unverified here).
2. Test-data clean-out, read-only look first: `docs/TEST_DATA_CLEANOUT_QUERIES.md`. Owner reviews; any deletion is a separate gated approval.
3. Promote draft 17 (`docs/drafts/migrations/17_scheduler_lanes.sql`) to a numbered migration, via the guarded workflow: read-only `validate_foundation` first, the dry-run log must list exactly that migration. The switch stays OFF.
4. Production secrets entered by the owner (never in chat, files or logs).
5. Turn the switch on for ONE lane (the plan lane), watch the heartbeat and the call log (status only), then add lanes one at a time. The kill switch must be tested off and on before the first paying client.
6. Only then retire the staging-style GitHub schedule for production purposes.
Every step above needs the owner's explicit go; this section authorizes none of them.
