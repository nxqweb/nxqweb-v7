# Tier cost sheet: TEMPLATE (structure only, written 2026-12-10)

**Why this exists.** Rule from `docs/MASTER_PLAN.md` W10: each tier step must give something a client can name and must cost us what we can cover. This file is the empty shape of that check.
**Public repo rule:** this repo is public, so NO numbers go here. Copy this template into a private place (password manager notes, a private spreadsheet), fill it there, and keep it there. Do not commit the filled copy.

## How to use (private copy)
1. One row per tier per feature that costs something. Leave a cell blank if unknown; never guess and write it as fact.
2. "Unit" = what we are billed in (per message, per minute, per GB, per page built, per hour of support). Take it from the provider's own price page on the day you fill it, and write that date.
3. "Per client per month" = unit price x expected use. Write the expected use you assumed next to it, so a later reader can challenge it.
4. A tier passes only if: price to the client minus the summed cost of everything that tier includes is at or above your own target. The target lives only in the private copy.

## Columns for the private sheet
| Tier | Feature a client can name | What triggers cost | Provider and unit | Date price checked | Expected use per month | Cost per client | Does the code enforce the limit? (yes/no/unknown, link the file) |
|---|---|---|---|---|---|---|---|

## Cost drivers to list (one row each, per tier)
- Hosting and builds (site deploys, number of pages: Starter 3, Growth 5, Intelligence 6, Enterprise custom, from `TIER_PAGE_CAPS`)
- AI: monthly report, assistant answers, daily summary (planned)
- Voice minutes: receptionist (planned)
- Translation: how many languages, who checks them, re-translation on every edit
- Storage: client files, product images, stock imports
- Email and notifications
- Payments: provider fees on the client's sales (who pays them must be written down)
- Trust and safety: scanning volume, owner review time
- Support: expected owner hours per client per month (the cost most often forgotten)
- Domain and certificates, if we pay them

## Questions the sheet must answer before a tier is sold
1. What can a client name that this tier adds over the one below? (If nothing, merge or drop the tier.)
2. Which cost grows with the client's success (traffic, orders, minutes)? Is there a cap or an overage rule?
3. Which promised feature is not built yet? (Cross-check `TIER_PROMISE_AUDIT_2026-12.md`; do not sell it.)
4. What happens at the limit: block, slow, or charge? Decide before launch.

Not legal or financial advice; a lawyer and accountant should review the real pricing and terms.
