# Brand rename runbook (written 2026-12-15)

The owner wants to be able to say "rename the company to X" and have it done fast. This is how.

## The short version
1. Owner tells Claude the new name (and, if wanted, the product name and the family prefix).
2. Claude runs the dry run, reads the follow-up list, and shows the owner the counts:
   `node scripts/rename-brand.mjs --company "New Name"`
3. Claude runs the rehearsal on a throwaway copy (about 2 minutes, every CI check):
   `node scripts/rehearse-rename-brand.mjs --company "New Name"`
4. If green, Claude applies it for real, runs `npm run test:ci-parity`, commits and pushes:
   `node scripts/rename-brand.mjs --company "New Name" --apply`
5. The steps outside the code (below) go to the owner as a checklist. The site and function deploys are the usual gated steps.

Options: `--product "New Name Web"` (default `<company>-Web`), `--family-prefix "New Name"` (default: the company, giving "New Name-Business", "New Name-Booking" and so on), `--include-docs` (also rename inside the notes in docs/; off by default), `--list` (show every file).

## What the command renames
The customer-facing brand everywhere in the code: the app (`src/`), the client-site templates (`templates/`), the example sites (`public/examples/`), the Edge functions (`supabase/functions/`), parked draft code (`docs/drafts/`), generated docs that CI compares with their generator (`docs/TIER_MATRIX.md`), `index.html`, `README.md`, and the tests that check that text (`scripts/`). It renames the exact current company word, the product name and the family names built from them. `brand.json` keeps the current names and a history of every rename.

Proven on 2026-12-15: a rehearsal rename to "Bright Wave" / "Bright Wave Studio" made 918 replacements in 254 files and **all 74 CI checks passed** in the copy.

## What it never renames, and why
| Left alone | Why |
|---|---|
| Code names: CSS classes and variables (`nxq-page`, `--nxq-gold`, `data-nxq-theme`), database names (`nxq_*`), ids, storage keys | Customers never see them; renaming them risks breaking stored data and styles |
| Secret and environment names (`NXQ_*`), request headers (`X-NXQ-*`), confirmation phrases (`APPLY-NXQ-SUPABASE-STAGING`) | Live settings and the owner's typed safety phrase; changing them is a gated, separate job |
| Markers saved in client records (`NXQ WEB WEBSITE SETUP REPORT`, `NXQ MORE INFO REQUEST`) | Old records contain them; the readers must still find them |
| E-mail addresses and host names | A mailbox or a Netlify site is renamed outside the code first; then the address is updated by hand |
| Applied migrations (`supabase/migrations/`) | History is never rewritten. Names stored in the database are renamed by ONE new migration (pattern: migration 258) |
| Workflow files (`.github/`) | Gated; their display names are internal and optional to change |
| SQL tests (`scripts/sql/`) | They read the database text the migrations wrote |

## Steps outside the code (the command prints this list every time)
- **Database:** one new migration, printed by the dry run under "Database rename": it redefines the two brand helpers from migration 332 and renames the stored display names (product families, products, outreach sender). Migration 332 must be applied first. Applying is a gated step (dry run, owner phrase, Approve).
- **Netlify:** if `VITE_COMPANY_NAME`, `VITE_PRODUCT_NAME`, `VITE_APP_NAME` or `VITE_SUPPORT_EMAIL` are set in the site's environment, change them there (they override the code). Then one site deploy (gated, about 15 credits).
- **Edge functions:** one `deploy_functions` run (gated) so e-mails, build commit messages and outreach use the new name. For Terium: done 2026-12-24 (UTC), run #371.
- **Client sites:** the template change reaches each client site on its next build; existing sites keep the old footer until rebuilt.
- **Pictures:** the favicon and any logo picture with the old name are redrawn by hand (`public/favicon.svg`, `public/app-icon.png`, `public/icons.svg`, `src/components/BrandLogo.tsx`).
- **Support e-mail:** the address lives in ONE place, `src/lib/appConfig.ts` (`supportEmail`); the portal reads it from there.
- **Domain, social handles, Stripe account name, voice account name:** owner-only, outside the code.

## Known limits
- The header on the public pages shows the company word with a small "Web" under it; that "Web" is separate text. If the new product name is not "<company> Web", Claude adjusts that one spot by hand.
- A product name containing a space ends up inside a few outbound User-Agent strings (for example `New Name Web-Provider-Health`). Harmless, but a name without spaces reads cleaner there.
- **Database messages (checked read-only on staging 2026-12-21):** about 43 database functions built customer-facing messages with the OLDER word "NXQ" and 2 with "NXQX". Migration 332 (`supabase/migrations/332_brand_name_in_one_place.sql`, was draft 38, owner chose Option A; APPLIED to staging 2026-12-24, run #370) moves the 31 customer-facing ones onto two helpers, `public.brand_company_name()` and `public.brand_product_name()`. Once it is applied, the database side of a rename is the short migration that `rename-brand.mjs` prints (two helpers plus the stored display names). The code rename does not edit migrations, so the printed database rename must run AFTER 332 is applied (it overrides the names 332 sets).
- Re-proven 2026-12-21: rehearsal to "Bright Wave" made 933 replacements in 256 files and all 74 CI checks passed in the copy.

## Renames done
- **2026-12-23: NXQX -> Terium** (product "Terium Web", families "Terium-Business" and so on). Code: `rename-brand.mjs --company "Terium" --product "Terium Web" --apply` (931 replacements in 255 files), plus by hand: the letter mark on the public pages now follows `appConfig.companyName`, a new "T" favicon, "Terium-managed" (the tool now catches `<company>-lowercase` words), the prospect-audit User-Agent, and the referral code example. The booking-page backdrop picture now uses `src/assets/brand-emblem.webp` (the word is painted into the picture, so redraw it on the next rename); the old `src/assets/nxqx-emblem.webp` is unused and waits for the owner's delete list. Database side: draft 38 (now migration 332) carries Terium (messages, stored display names, new referral codes start with TER); applying it is gated. Left on purpose: saved markers, code names, secrets, internal order-number prefix (stores show their own prefix), the support e-mail and site host names (new domain not bought yet), the GitHub/Netlify/Supabase project names.
