# Proof checklist: multi-page and reviews (written 2026-12-04, nothing applied yet)

Run this only after the owner approves applying the parked patches. Use a disposable test client, never a real one. Claude applies each patch with `git apply`, runs `npm run test:ci-parity`, then asks for the guarded run; the owner's Approve click is always theirs.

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
