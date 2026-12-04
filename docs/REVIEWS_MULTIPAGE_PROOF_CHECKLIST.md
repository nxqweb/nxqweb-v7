# Proof checklist: multi-page and reviews (written 2026-12-04, nothing applied yet)

Run this only after the owner approves applying the parked patches. Use a disposable test client, never a real one. Claude applies each patch with `git apply`, runs `npm run test:ci-parity`, then asks for the guarded run; the owner's Approve click is always theirs.

## Combined proof plan (2026-12-04, owner chose a fresh test client)
Why: the first Starter test client never had a website built (its build plan is empty and it has no runs), so the rebuild after the owner-card approval has nothing to start from. The approval step itself works.

1. Fresh disposable client, normal flow: brief with two reviews -> owner approves setup -> first build. Proves multi-page and reviews (table below, steps 1 to 4).
2. On that same client, once its first run reaches a final state, use the Redesign panel: upload a logo and a background, send the request, approve it on the owner exceptions card. Proves the card, the rebuild and the logo and background (`docs/PHASE6_CLICK_CHECKLIST.md`, steps 5 and 6).
3. Growth, colon and link reviews (table steps 5 to 7) only if credits allow; otherwise they stay owed in the handoff.

Open question, not verified: the rebuild only starts when the earlier run is final (published, failed or cancelled). If the first run stops at the owner publication gate, stop and report it. Do not force it.
Budget: about 15 credits per build, 117 left, builds OFF between runs.

## Order
1. Function patches: `build-business-website.multi-page`, `prepare-build-plan.multi-page`, `build-business-website.reviews`, `prepare-build-plan.reviews` -> guarded `deploy_functions` run.
2. Site patches: `template-reviews-section`, `client-form-reviews` -> one site deploy (also ships the earlier F11 and F12 fixes).
3. Plans-page wording last, only after step 4 passes.

## Click table (owner, about 15 minutes)
| # | Do this | Pass looks like |
|---|---|---|
| 1 | Sign up a new test client on Starter and fill the website brief; in "Customer reviews (optional)" type two lines like `Quick and tidy - Sam, Dallas` | The brief submits |
| 2 | Approve the client in the owner screen | The build starts |
| 3 | Open the preview | Home, Services and Contact pages only (Starter is 3 pages); both reviews show with names |
| 4 | Repeat with the reviews box empty | No reviews section anywhere on the page |
| 5 | Repeat on Growth | Five pages; the menu links all work |
| 6 | Type a review containing a colon, e.g. `Loved it: 5 stars - Pat` | It shows with the colon, not cut in half |
| 7 | Type a review with a web link | The review is dropped, the site still builds |

## If something fails
Stop. Do not fix on the live branch. Record the failure in `docs/NXQ_RUNTIME_HANDOFF.md` and revert with a normal revert commit plus another guarded run.
