# Phase 6 click checklist (logo + background proof)

One page, in order. Use the disposable Starter test client only, never a real client. Builds stay OFF; the preview costs no production credits.
Source of truth for the why: `docs/DEPLOY_DAY_PLAN.md`, Phase 6. Addresses below are paths on the site's own domain.

| # | Where | What to do | Expected |
|---|---|---|---|
| 1 | Sign in as the test client (private window, NOT the admin login), open `/client/business/changes` and press "Redesign my website" (or add `?mode=redesign`). The card is inside that panel, below the look options. | Find "Your logo and background". Upload a see-through PNG logo and a background picture. Tick "show my name". | Each shows "Being checked for safety", then (after the safety scan runs) "Ready. It shows on your website the next time your site is updated." |
| 2 | Same panel | Fill the rest, then send the redesign request. | "Redesign request submitted." |
| 3 | Sign in as owner, open `/owner/preview-requests` | In "Preview approval queue", press "Approve preview request" on that client's request. | "Preview request approved. Nothing was deployed." |
| 4 | Same owner page | Press the prepare/queue button that appears after approval. | "queued record created". |
| 5 | Wait a few minutes (the dispatcher wakes the workers) | Tell Claude "build done". | Claude reads the step output: `brand_pictures` = 2, `static_seo.applied` = 9 parts. |
| 6 | Open the PREVIEW site | Check: view-source has the real title and description; logo in header and big panel; background softened, text readable; same at phone width; "show my name" off hides the name. | All pass. |

**Not verified in the repo:** what happens between step 4 and the finished build (which worker picks it up, and whether the rebuild really goes through the template ref the builder reads). If anything after step 4 does not match, stop and send a screenshot. Do not rebuild (credits).

Only after step 6 passes does the public plan wording mention the logo and background.

## Result of the first run (2026-12-03, Starter test client, staging)
- **Steps 1 and 2 PASSED.** The brand card is inside the Redesign panel; logo and background both went "Being checked for safety" then "Ready"; "My own picture" and "show my name" saved; the redesign request was accepted and appeared in Request history.
- **Step 3 onward is BLOCKED by a product gap, not a bug (finding F13).** The request went "classifying" then "blocked" (design requests route to owner review, and staging has no external AI classifier, so it takes the safe fallback). No owner screen lists a blocked redesign request: `/owner` shows 0 owner decisions, `/owner/preview-requests` has nothing for it and `/owner/exceptions` lists only old alerts. So there is no click path from "blocked redesign" to "queued rebuild". Until one exists, the logo and background build proof needs another route.
- **F12 (cosmetic), FIXED 2026-12-03 in the repo:** after a picture was Ready, the line under the card still said "It is being checked for safety" (leftover save message). The Check picture status button now clears it; live after the next site deploy.
- **Owner decision needed (Option A / B / C):** A) build an owner card for blocked redesigns with an approve-and-rebuild action (new code, probably a migration: gated); B) interim manual handling documented in the playbook, no code; C) prove the build with a fresh test client through the normal setup approval instead.
- **Owner chose Option B (2026-12-03):** interim manual handling is written in `docs/NEXT_LOCAL_CLIENT_PLAYBOOK.md`, section 2b. It does not prove the logo and background build; that still needs Option A (an owner rebuild path) or Option C (a fresh test client through setup).


## Result of the second run (2026-12-05, fresh Starter test client, staging)
- **Steps 1 to 6 PASSED** through the owner card and the database timer (see the handoff entry "LOGO AND BACKGROUND PROOF PASSED"). Build output `brand_pictures` = 2 and static SEO 9 parts; logo in header and big panel, softened background, text readable on the live site.
- Not yet checked: phone width, and the "show my name off" case.
