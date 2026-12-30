# Audit summary (safe, public)

Full findings, including all security detail, went to the owner in chat only. This file is the public-safe summary required by `CLAUDE.md`.

## Audit 1: 2026-12-21 (whole repo + staging, read-only)

Scope: Supabase staging (read-only connector), the whole repository including git history, every client flow, and product ideas. Nothing was built, changed, deleted, applied or deployed.

### Results in one line each

- **Secrets:** none found in the working tree or in git history. Only fake test fixtures and an empty `.env.example`.
- **Build health:** `npm run build` passes, lint clean, 0 production dependency advisories. Two dev-only dependency advisories (fix: `npm audit fix`).
- **Edge functions:** what is deployed matches the repository folders exactly.
- **Migration history:** the numbering gaps (002, 056-059, 062-089) were never used in git history; staging and the repository match from 001 to 319. Nothing to fix.
- **Staging Disk IO warning:** caused by background job volume and one slow scheduled query on a large log table, not by saved dashboard queries. Fix to make: an index plus a retention job for the growing log tables, and fewer or skip-when-idle dispatchers (migrations, gated, one at a time). **Part 1 done 2026-12-21:** migration 320 (index plus 30-day retention) applied to staging; the slow scheduled query dropped from about 8 s to about 0.2 s per run. **Part 2 done 2026-12-21:** migration 322 applied; fewer every-minute background jobs, and jobs refused by the billing guard back off instead of retrying every minute.
- **Stuck job:** one queued job retries every minute after being refused by the allowance guard. Fix to make: a refused claim should mark the job blocked.
- **Public endpoints:** several public forms need stronger bot checks and rate limits. Fix to make: Turnstile and per-visitor limits in front of public writes. Detail with the owner.
- **CI:** the scheduled dispatcher on `main` fails every run because `main` is not allowed to use the staging environment. Fix to make: disable that schedule on `main` (gated: workflows).
- **Database tidy-up:** about 35 empty tables and about 70 functions are unused; some are kept for parked patches. Fix to make: one reviewed clean-up migration after backups exist.
- **Client flows:** the website setup draft should be saved on the server, the setup form should not contain a plan picker, clients need a direct "message the team" path, and the portal home should focus on the next step. Commerce needs real checkout, search and filters, product pages and automatic emails. Booking patches 30 to 32 are ready to apply now that 317 to 319 are live.
- **Stale doc:** `docs/LAUNCH_GAPS_RECEPTIONIST_AND_SITES_2026-12.md` still says 306 to 309 are not applied; they are.

### Next fixes

Offered to the owner as labelled options in chat. No fix starts without the owner's choice, and gated steps keep their own approval.
