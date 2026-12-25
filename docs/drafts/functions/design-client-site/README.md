# Setup guide: design-client-site (the AI designer)

DRAFT, not deployed. To adopt it: move `index.ts` to `supabase/functions/design-client-site/`, add it to `supabase/config.toml` (`verify_jwt = true`), to `scripts/edge-function-manifest.mjs` (`client-jwt`) and to the guard list in `scripts/validate-paid-capability-enforcement-contract.mjs` (guard: `nxq_ai_hold`), and raise the function count in `docs/DEPLOY_DAY_PLAN.md`.

A signed-in client who has paid describes their website in their own words. The AI asks up to three short questions, makes three designs one after the other, the client picks one and gets three change rounds. The steps are in `supabase/functions/_shared/ai-designer-steps.mjs`, the questions to the AI in `ai-designer.mjs`, the two rules every design has to pass (no two sites alike, nothing off the shelf or made up) in `design-check.mjs`. **The AI never writes page code**: it picks from fixed lists and writes plain words.

Tested against a pretend AI only (`scripts/test-ai-designer.mjs`, `scripts/test-ai-designer-function.mjs`); **never tried on the real one**.

A finished design goes into the website plan (`prepare-build-plan`). The owner still approves the site before it goes live.

## Settings (function secrets, typed by the owner, never in chat or source)
| Name | What |
|---|---|
| `SITE_DESIGNER_ENABLED` | `true` turns it on; anything else answers "off" (503) |
| `SITE_DESIGNER_PORTAL_URL` | the portal's address, the only site that may call it |
| `NXQ_AI_MODEL_PROVIDER_URL`, `NXQ_AI_MODEL_PROVIDER_TOKEN`, `NXQ_AI_MODEL_PROVIDER_PROTOCOL` | the same AI settings the site planner uses (`docs/PLUG_IN_CHECKLIST.md`); the protocol must be `anthropic_messages` |

The models are fixed in `ai-designer.mjs` together with their prices, because the money limit is worked out from both: Opus 5.6 designs, Sonnet 5.6 does the change rounds, Haiku 5.5 asks the questions.

## Switching it on (every step is gated)
1. Migrations from drafts 54 (allowance) and 62 (where designs are kept).
2. The owner sets the allowances on /owner/billing.
3. Functions deploy with this function and the changed `prepare-build-plan` and `build-business-website`, still switched off.
4. The settings above, then two or three real test clients.
5. `siteDesignerOn = true` in `src/lib/siteDesignerConfig.ts`, then a site deploy.

## Known limits
- One request makes one AI call, because a function may only run for 150 seconds. The page asks again until three designs are there.
- An AI call that broke off is counted at its highest possible cost.
- Website clients only. Stores and booking pages do not read the design yet.
