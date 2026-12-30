# Facts I stated from memory: verification log (2026-12-10)

Rule: nothing below is a legal or product fact until its row says VERIFIED with a source. This session's network blocks the sites needed, so only the first row could be checked, locally. Do not rely on the UNVERIFIED rows; the lawyer or a read of the source decides.

| Claim (where used) | Status | How checked |
|---|---|---|
| `btree_gist` lets an exclusion constraint combine a plain id equality with a time-range overlap, so two overlapping confirmed bookings for one resource are impossible (`W4_BOOKING_REVIEW.md`) | **VERIFIED locally (PostgreSQL 16)** | Extension ships with the server (version 1.7) and is marked `trusted = true` in its control file. A test table with `exclude using gist (res with =, during with &&)`: an overlapping booking for the same resource was rejected, a different resource at the same time was accepted, and a back-to-back booking (end equals next start) was accepted. Without the extension, the same constraint fails ("no default operator class for gist"). |
| Same, on the HOSTED database plan | UNVERIFIED | Only a local Postgres was tested. Confirm the extension can be created on the actual hosted project in a read-only way before relying on it (gated; part of any booking migration). |
| US online providers must report apparent child sexual abuse material to the NCMEC CyberTipline; no duty to proactively scan; preservation duty and length; penalties (`W2_TRUST_AND_SAFETY_DESIGN.md`, `MASTER_PLAN.md`) | UNVERIFIED | Fetch of the statute text failed (site not reachable from this session). Lawyer question 13 stays open. |
| What Stripe prohibits or restricts, and its rules for platforms and marketplaces (`MASTER_PLAN.md`, lawyer question 27) | UNVERIFIED | Fetch of Stripe's restricted-businesses page failed. Owner should read the current page before signing up. |
| Whether a small site builder may show listings from a large real-estate site, and what the access, branding and display rules are (`MASTER_PLAN.md` property family, lawyer question 36) | UNVERIFIED | Fetches failed. Treat "link out only" as the safe default until a source is read. |

## To finish the unverified rows
Either allow those sites in this environment's network settings (the owner's call; see the environment network documentation) and ask for another pass, or have the lawyer and the owner read the primary sources. Nothing in the repo should be changed on the strength of these rows until then.

## Decision (owner, 2026-12-10)
Option B: network settings stay as they are. The NCMEC, Stripe and Zillow rows stay UNVERIFIED until the owner and the lawyer read the primary sources (questions 13, 27 and 36 in `LAWYER_QUESTIONS.md`).
