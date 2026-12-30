# Plan to the June 16, 2027 launch (written 2026-11-04)

**Status: PLAN ONLY.** Nothing here is applied, deployed or paid for. Dates are targets, not promises. The evidence-based status of the product is the "Canonical launch checklist" in `docs/NXQ_RUNTIME_HANDOFF.md` (code / staged migrations / live verification, kept separate) and the money and decision gates are in `docs/REAL_LAUNCH_GATE.md`. This file adds the calendar and the waitlist strategy on top; it does not replace either.

## The shape (224 days from Nov 4, 2026 to Jun 16, 2027)

| Phase | Dates | Days | Goal |
|---|---|---|---|
| 1. Launch-ready | Nov 4, 2026 to about Jan 4, 2027 | 61 | The product is tested well enough to take creators and a waitlist without surprises |
| 2. Waitlist and creators | about Jan 4 to Jun 16, 2027 | 163 | Creators get free sites, the waitlist grows toward 1,000, everything stays stable |
| 3. Launch | Jun 16, 2027 | 1 | Invite the waitlist in waves; turn on live Stripe and the AI key once they exist |

The owner's rule for phase 1: **everything built and ready except the AI key and live Stripe.** The AI Desk copy-paste (about 1-2 minutes per site) covers the missing AI key; free creator sites need no billing, so live Stripe is not needed for them.

## Phase 1: launch-ready (to about Jan 4)

Done by Claude without gates (docs, tests, local code, commits to the safe branch; pushes are free while Netlify builds are OFF):
1. See the new screens: owner sends screenshots of the first real client's store, `/owner/store-look`, `/owner/client-lifecycle` and the setup form (the sandbox cannot open the Netlify host). Fix anything wrong in ONE batched commit.
2. Draft migrations for the waitlist (03) and add-on packs (04), tested on the local Postgres harness (`docs/drafts/migrations/`).
3. Plans and maps: `docs/BUSINESS_SUITE_PLAN.md`, `docs/TABLE_MAP.md`, `docs/CREATOR_OFFER_ONE_PAGER.md`.
4. Keep `npm run test:ci-parity` green before every push.

Needs the owner (a specific yes each time, per `CLAUDE.md`):
- **Waitlist route** (Option C from chat: a free outside list tool now, an in-app list later). An outside service is a stop-and-ask item.
- **Where creator sites live:** staging (free, no backups, fake or low-stakes data only) or a separate production project before anyone real joins.
- **How many creators** in the first wave (affects Netlify credits).
- Applying any migration (waitlist, add-on packs): the owner types `APPLY-NXQ-SUPABASE-STAGING` and clicks Approve; Claude reads the log.
- One site build, only when the owner turns builds ON, then publishes by hand (Auto Publishing stays locked).

The ten clean end-to-end runs (A8) are the real "launch-ready" test, and **credits and the build guard, not code, decide their calendar**: see `docs/TEN_CLEAN_RUNS_PLAN.md` (6 of 10 done, verified in the database on 2026-11-12; a new QA site cost about 45 to 60 Netlify credits when last measured; the default build guard allows about one approve run per cycle). They are fictional clients started from Launch readiness: the APPROVE path goes through approval, a private GitHub repo, a Netlify preview and production, and maintenance; the DENY path passes only if nothing at all is created. Each needs real Supabase, GitHub and Netlify evidence, and the owner signs off after ten. Target: finished by about Jan 4.

## Phase 2: waitlist and creators (about Jan 4 to Jun 16)

- **Runbooks (written 2026-11-04):** `docs/WAVE_RELEASE_RUNBOOK.md` (wave size arithmetic, go/no-go, stop rules), `docs/CREATOR_ONBOARDING_SHEET.md` (per-creator steps) and the draft in-app waitlist package `docs/drafts/waitlist/` (switched OFF, promotion rehearsed in a scratch copy).
- **Release in waves, not all at once.** Today's caps are roughly 4-12 new sites a month (Netlify credits plus the build guard `max_builds_per_cycle`); see `docs/REAL_LAUNCH_GATE.md` section F. A list of 1,000 people cannot all get a site on day one, so the "your site is ready" email goes out in waves (for example 20-50 people), and the owner decides each wave size. The draft waitlist has `owner_waitlist_invite_wave` for exactly this.
- **Creators get a free site** and give something back (see `docs/CREATOR_OFFER_ONE_PAGER.md`). Each creator is a real client: real data, so backups and the legal wording matter before the first one.
- **Backups:** Supabase is on the Free plan with no backups. Until Pro, run the manual copy in `docs/BACKUP_AND_RESTORE.md` on a schedule.
- **Waitlist data is personal data.** The consent line, an honest "no site yet" message and a one-click removal that erases the row are the minimum. Terms and Privacy are still drafts and the lawyer review is parked.

## Money and the spending hold
The owner's hold (no card, no paid keys, no lawyer) runs to about July 2027, **after** June 16. Items that need money, from `docs/REAL_LAUNCH_GATE.md` section A: live Stripe (A1), AI key (A2), email provider and domain (A3), production Supabase (A4), lawyer (A5), paid scanner (A6), bigger Netlify plan (A7). Each needs a dated decision from the owner; none is assumed here. Prices there are unverified, check each vendor page.

## What is left, as of 2026-11-04
- [ ] Screenshots of the new screens (owner)
- [ ] Candle client: products added, one practice order, one photo upload test (the Scanii free trial has about 46 scans left)
- [ ] Waitlist route chosen; creator count; staging vs production for creators (owner)
- [ ] Theme and background picks applied to generated sites (function change plus a `deploy_functions` run; needs approval)
- [ ] Email wiring drafted OFF by default (Resend, needs the owner's account later)
- [ ] Ten clean end-to-end runs; production database and backup decision
- [ ] The decisions B1-B5 in `docs/REAL_LAUNCH_GATE.md` (what "cancel" does to a live site, deletion, product lines, SSL-expiry check)

## Group A decision (2026-11-23, owner): manual mode (Option B in `docs/READINESS_GATE_MAP.md`)
The three key-dependent checks (email dispatcher, change classifier, AI build plan) are to be marked not required for launch, with the reason on each row; AI key and Resend are post-launch upgrades. Not applied yet: it is a gated change and needs the owner's go. The file scanner is separate.

## Finish line check (2026-11-05, owner asked "how far until only Stripe and the AI key are left?")
Code and staged migrations (checklist sections A and B) are essentially done: migrations 248-287 applied to staging, parity 74/74. The gap is live verification (section C). What stands between today and "only Stripe and the AI key left":
- [x] Ten clean approve runs: **10 of 10** (verified in the database 2026-11-23; the readiness check flipped: Launch readiness **21/26 (81%)**, 5 blocking, seen 2026-11-23 9:41 PM). About 30 credits per run IF the double-deploy fix works (fix deployed to staging in run #283; unproven until the Netlify Deploys list of run #4's QA site is read). Plan: 3 runs before Nov 22, 3 after, so roughly the end of November.
- [ ] Theme and color picks applied to generated sites (owner picks; function change + approved `deploy_functions`).
- [ ] Waitlist: owner chose a free outside tool for now (Option C); promoting the in-app draft is a gated migration and is NOT decided.
- [ ] Decisions B1-B5 in `docs/REAL_LAUNCH_GATE.md`, and staging vs a separate production project for creators.
- Not "Stripe or AI", but also not free: email (Resend + a verified domain, A3), a production database with backups (A4, about $25/mo unverified), the lawyer read (A5). All sit under the spending hold to about July 2027, so Jan 4 means "everything except Stripe, the AI key and the paid items", and these three stay open until June 16.
- The Team hours add-on was CANCELLED by the owner (2026-11-05); see `docs/BUSINESS_SUITE_PLAN.md`.

## Launch readiness 2026-11-12: 20/26 (77%) after `run_evidence_suite`
Ready: all security, runtime, QA-flow, provider-health, SEO and recovery checks. Remaining 6: ten clean runs (10 of 10 verified 2026-11-23; readiness now 21/26), change classifier + build-plan AI (AI key), notification dispatcher (Resend), file scanner (Scanii), owner launch signoff. Live Stripe is optional in the current launch mode. The evidence checks expire after 7 days (next refresh due by 2026-11-19).

## Decisions recorded 2026-11-12 (owner took the defaults on `docs/OWNER_DECISION_SHEET.md`)
- Waitlist route: keep the free outside list tool for now; the in-app waitlist stays a draft (OFF, not promoted).
- Creators' sites live on STAGING first (fake or low-stakes content only: it is the Free plan with no backups); move to a separate production project before anyone real depends on it.
- Wave 1 = 5 creators (about 150 to 225 Netlify credits at 30 to 45 per site).
- B1 to B5 (cancel, deletion, free first month, product lines, SSL check) are settled as listed in `docs/REAL_LAUNCH_GATE.md`.

## Timeline from 2026-12-14 to June 16, 2027 (written 2026-12-14)

**Status: PLAN ONLY.** Dates are targets. Nothing here is deployed, paid for or approved by being written down. Progress lives in the "Canonical launch checklist" in `docs/NXQ_RUNTIME_HANDOFF.md`, not here.

Where things stand: staging has migrations through 311 (places, stock, booking with no double booking). The new booking and places screens exist in source but are not deployed. A site deploy and a functions deploy (two build functions import a changed helper) are both still ahead and need the owner's explicit yes. Preflight: `node scripts/preflight-deploy-day.mjs`.

| When | What | Who |
|---|---|---|
| Dec 2026 | Owner tests booking on staging with a real account; owner decides on a combined site + functions deploy (`docs/DEPLOY_DAY_PLAN.md`) | Owner decides, Claude prepares |
| Dec 2026 | Owner picks on the detour list (`docs/DETOUR_LIST_2026-12.md`): backgrounds and logos for new clients | Owner picks |
| Jan 2027 | Remaining owner decisions: appointment retention (B3, waits for the lawyer), taste questions T1/T2, receptionist plan section 11 | Owner |
| Jan to Mar 2027 | Safe local work only: tests, docs, drafts, polish. Phone story-scroll test on a borrowed phone | Claude, owner for the phone |
| Feb to Apr 2027 | Pick creators for wave 1 (5), prepare onboarding sheets, grow the waitlist with the free outside tool | Owner, Claude prepares sheets |
| Apr to May 2027 | Wave 1 creators get free sites on staging (low-stakes content only); weekly manual backup copy until a paid plan exists | Owner approves each build |
| Early June 2027 | Dress rehearsal: full preflight, validate_foundation, one end-to-end client run, rollback notes read | Both |
| Jun 16, 2027 | Launch in waves per `docs/WAVE_RELEASE_RUNBOOK.md` | Owner |

### Decision for the owner: when to open the outside accounts
The voice account, Stripe and the AI key all cost or may cost money, and your recorded hold (no card, no paid keys, no lawyer) runs to about July 2027, **after** June 16. I earlier suggested opening test-mode accounts in January without accounting for that hold. That was my miss. Whether test modes are free is unverified, so check each provider's current pricing yourself.

- **Option A (matches your hold):** open nothing until the hold ends. Launch June 16 in manual mode (AI Desk copy-paste, free creator sites, no live Stripe), as decided on 2026-11-23. Live Stripe, the AI key and the voice account follow after July.
- **Option B:** open test-mode accounts early, only if each is confirmed free with no card. Lets us test payments and the receptionist for real before launch.
- **Option C:** lift the hold for one item (for example the production database with backups) and keep the rest held.

Decided 2026-12-14: Option A (see `docs/OWNER_DECISIONS_2026-12.md`, A1). Opening any account is a gated step and needs your explicit yes.

### What does not move with the calendar
Live verification (checklist section C) depends on credits, the build guard and your approvals, not on code. Key rotation goes last. The test-data clean-out waits for a paid plan with backups. The lawyer review comes after Stripe is live and before the first paying client.
