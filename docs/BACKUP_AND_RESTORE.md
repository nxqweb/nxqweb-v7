# Backups and "something got hacked": what exists, what to check, how to restore (written 2026-10-29)

Plain rule: nothing here needs a new build, and nothing here is a secret. Never paste a password or key into chat; if a step needs one, you type it yourself into the tool.

## What is already backed up, without you doing anything
| Thing | Where the copy lives | How you get it back |
|---|---|---|
| All code (the NXQX app, her store page, the templates, the database migrations) | GitHub, every commit, branch `safe/checkpoint-autonomy-wave35-sales` | Any older commit can be checked out or redeployed. |
| Recent website versions (the app and each client site) | Netlify keeps past deploys for **30 days on the free plan, 90 days on paid plans**, then deletes them. The one that is live and the newest good one are always kept (Netlify docs, checked 2026-12-25) | Netlify -> the site -> **Deploys** -> pick an older green deploy -> **Publish deploy**. Instant, no build. Older than that: rebuild from the site's private GitHub repository, which costs a build. |
| A client's generated website | It is rebuilt from the client's saved answers and photos, so it is never the only copy | Ask Claude to rebuild it (costs one build). |

## Confirmed 2026-10-29 (owner checked the dashboard)
- Supabase project `nxqweb-staging` is on the **Free plan: it has NO scheduled or point-in-time backups.** The Backups page says "Free Plan does not include project backups. Upgrade to the Pro Plan for up to 7 days of scheduled backups."
- So today the database has no automatic safety net. That is acceptable for staging with test data, and it must change before real clients or live payments: **upgrading to Pro (or taking a manual copy first) is a launch step.** Owner plan: upgrade when paid.
- Storage (client photos and files) is not inside a database backup either.
- [ ] Until then: take a manual copy (below) before any migration you are unsure about, and before the real launch.

## A manual copy of the database (only needed if there are no daily backups)
On your own computer, with the Supabase CLI logged in and the project linked, you type the database password yourself when asked:
1. `supabase db dump --linked -f nxq-backup-YYYY-MM-DD.sql` (the data and structure).
2. Keep the file somewhere private, NOT in the repository and NOT in a shared folder.
3. Do this before any migration you are unsure about, and monthly.

## If a client's website is defaced or broken
1. `/owner/production-status` (Live websites) -> **Go back to an older version** -> pick the website and the last good version (built 2026-12-25, works after the next functions deploy and site publish; not yet tried on real Netlify). The same by hand: Netlify -> that site -> Deploys -> the last good deploy -> **Publish deploy**. The next update starts from the newest version again, so have the problem fixed first.
2. Tell Claude what you saw. Claude checks the recent commits and the security scan results for what changed.
3. If the site's own login or form was abused: **Pause** that client in `/owner/client-lifecycle` (stops new orders, requests and inquiries; the site stays visible), then fix, then Resume.

## If you think a password or key leaked
1. Rotate it at the source (Supabase, Netlify, GitHub, Stripe, Scanii), then update the matching GitHub Actions secret or Supabase function secret (names only are in `docs/NXQ_RUNTIME_HANDOFF.md`).
2. Tell Claude which one. Claude runs `node scripts/check-sensitive-changes.mjs --tree` to make sure no value was ever committed, and checks recent commits.

## If data is lost or corrupted
1. Do NOT keep clicking around; stop and tell Claude what you saw and when it started.
2. Supabase -> Database -> Backups -> restore to a point just before it happened (this is a gated, one-way action: ask Claude first so we confirm the time and what will be overwritten).
3. After a restore, Claude re-runs the read-only `validate_foundation` check and compares the migration list.

## What now watches for trouble (GitHub Actions: "NXQ Security Audit")
- Every push to a `safe/**` branch and every pull request: the full security checks, a production dependency audit, and a scan of the lines that changed for anything shaped like a secret (the value is never printed). Changes to workflows, migrations, server functions, dependencies, feature switches and `CLAUDE.md` get a visible notice in the run.
- Monthly (the 1st) and on demand: a scan of everything checked in, plus a full dependency audit including build tools.
- Not covered by this scan: what is already deployed on Netlify or in Supabase can change without a commit. Check the Netlify deploy list and Supabase settings if something looks off.

## What has really been tested (2026-12-25)
- **A database copy comes back whole, on a local copy only.** Every migration plus 25 made-up clients: dumped, restored into an empty database, then compared (tables, access rules, triggers, links between tables and every row were the same). Not yet done with the staging database, its logins or its stored files.
- **The weekly drill (`run-backup-restore-drill`) is a check on paper.** It notes which version of a site was live and checks that the note is complete and unchanged. It does not bring back a site, a file or the database, so "passed" there is not a restore.
- **Files** (photos, logos, documents) have no second copy, and no database backup includes them.

## The nightly backup (built 2026-12-25, NOT switched on)
A locked copy of the whole database (logins too) and of every uploaded file, every night, in a storage account that is not Supabase. Code: `supabase/functions/run-nightly-backup`.
- **Locked with the owner's key.** The server can only lock. The key that opens lives in the owner's password manager, so a break-in at Supabase or at the storage account does not open old backups. **If that key is lost, no backup can be read.**
- **Left out:** two log tables that nothing depends on. Every new table is saved by itself. Vault secrets are never in it: after a restore they are entered again.
- **Tested with `scripts/test-backup-restore-local.mjs`** on a local copy: the real function saved 225 tables (120,000 rows) and the files, a second empty database was loaded from it, and every row was the same. Not yet done with a real storage account.

### Switching it on (each step needs the owner's yes)
1. Make the key on the owner's computer: `node scripts/backup/make-backup-key.mjs <a folder outside this repository>`. The private file goes into the password manager and is then deleted from the computer.
2. Make a private storage bucket (Cloudflare R2 or any S3-compatible one) with a **30-day lock**, so that a stolen key cannot delete backups, and automatic deletion after **90 days**. Make an access key for that bucket only.
3. The owner enters five function settings in Supabase: `NXQ_BACKUP_S3_ENDPOINT`, `NXQ_BACKUP_S3_BUCKET`, `NXQ_BACKUP_S3_KEY_ID`, `NXQ_BACKUP_S3_SECRET`, `NXQ_BACKUP_PUBLIC_KEY`.
4. Deploy the functions, then apply draft 65 (the timer, and a notice when no backup worked for 26 hours).
5. The next morning: open the first backup with `restore-backup.mjs` (it only looks), then do one real restore into an empty spare project. Only then call it a working backup.

### Bringing it back
1. New Supabase project, apply every migration up to the number the backup names. 2. `node scripts/backup/restore-backup.mjs --date <day> --key <file>` checks it, `--database` loads the tables, `--files` uploads the files. It refuses a database that already has accounts in it. 3. Enter the secrets again, deploy the functions, point the app at the new project. 4. Anyone who was deleted on request after that night must be deleted again.
