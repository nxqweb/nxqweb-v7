# Draft: sort-spoken-products (the smart sorter for "talk to add products")

Finished source that is NOT deployed and NOT in `supabase/functions`. Tested only against a pretend AI (`scripts/test-talk-sorter.mjs`); **never tried on the real one**.

A signed-in client with an active shop product sends the words they said or typed. An AI sorts them into products. The browser then checks the answer against the words (`src/lib/talkSorter.ts`): a price or count the client never said is left empty and asked for. Nothing is saved, published or logged here.

Free for clients, 60 uses a calendar month each (owner decision 2026-12-22). When the uses are gone, the AI is down or the talk is very long, the page quietly uses its simple sorter, so nobody is ever stopped.

Off by default: without `PRODUCT_SORTER_ENABLED=true` every request is answered "off" (503).

## Settings (function secrets, typed by the owner, never in chat or source)
| Name | What |
|---|---|
| `PRODUCT_SORTER_ENABLED` | `true` turns it on |
| `PRODUCT_SORTER_PORTAL_URL` | the portal's address, the only site that may call it |
| `PRODUCT_SORTER_MODEL` | optional; empty means `claude-haiku-5-5`, the low-cost model the cap was worked out for |
| `NXQ_AI_MODEL_PROVIDER_URL`, `NXQ_AI_MODEL_PROVIDER_TOKEN`, `NXQ_AI_MODEL_PROVIDER_PROTOCOL` | the same AI settings the site planner uses (`docs/PLUG_IN_CHECKLIST.md`); the protocol must be `anthropic_messages` |

Set a monthly spending limit at the AI provider too. The platform's own cost limit and emergency stop (`nxq_platform_cost_settings`) also apply; they count whole cents, so each use is written down as 1 cent although it costs less.

## Adopting (every step is gated)
1. DONE 2026-12-22 (UTC): migration 327, the monthly cap, is applied to staging (run #359).
2. Copy this folder to `supabase/functions/sort-spoken-products/`, add `entry("sort-spoken-products", false, ...)` to `scripts/edge-function-manifest.mjs` and `[functions.sort-spoken-products]` with `verify_jwt = false` to `supabase/config.toml` (it checks the sign-in itself, like `store-card-account`), flip the "still only a draft" check in its test, run CI parity, deploy the functions.
3. Set the settings, then try about ten real talks, also messy ones, and read the drafts next to the words.
4. Set `smartSortOn` (and `talkToAddOn`, if it is still off) to true in `src/lib/talkToAdd.ts`, then a site deploy.

## Known limits
- The model, its price and the 60 a month belong together. Changing one means doing the sum in the test again.
- A use counts when the AI worked but its answer could not be used, because that costs money too.
- The privacy page should name the AI provider before real clients use this.
