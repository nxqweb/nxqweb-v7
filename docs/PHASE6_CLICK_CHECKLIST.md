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
