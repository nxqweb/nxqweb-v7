# Setup guide: design-client-site (the AI designer)

DRAFT, not deployed. To adopt it: move `index.ts` to `supabase/functions/design-client-site/`, add it to `supabase/config.toml` (`verify_jwt = true`), to `scripts/edge-function-manifest.mjs` (`client-jwt`) and to the guard list in `scripts/validate-paid-capability-enforcement-contract.mjs` (guard: `nxq_ai_hold`), and raise the function count in `docs/DEPLOY_DAY_PLAN.md`.

A signed-in client who has paid describes their website in their own words. The AI asks up to three short questions and proposes three ideas in words. The client picks one, and **Claude draws that home page from zero in its own code**, looks at its own screenshots on a computer and a phone, and fixes what is wrong. Then there are three change rounds. A finished page goes into the website plan (`prepare-build-plan`) and is built by `build-business-website`; the owner still approves the site before it goes live.

Tested against a pretend AI and a pretend drawing room only (`npm run test:ai-designer`, `test:ai-designer-function`, `test:site-designer-page`); **never tried on the real one**.

## How a drawing is made
| Step | Where | What stops it |
|---|---|---|
| Questions and ideas | one short AI call each (`_shared/site-ideas.mjs`) | 20 short calls per client, ever |
| Drawing | a sealed room of Claude Managed Agents (`_shared/drawing-room.mjs`), up to an hour; the page asks "look" now and then | a hard limit in dollars that Anthropic enforces, a clock, a fixed number of rounds |
| Our own check | every line of the code, the words, and how close it is to other clients' sites (`_shared/drawn-site.mjs`, `drawing-judge.mjs`) | what does not pass is never shown |
| A second pair of eyes | one look by Claude at the pictures; its first question is whether this is how the trade really does it | one round |

What a drawing may never do: load, send or store anything, open an address, write page code, bring a form of its own. The page also carries its own content policy, so only our contact form, the visitor counter and the chat can reach our server. The phone number, email address, contact form, photos, reviews, menu, logo, store and booking links are places in the drawing that the builder fills in. In the portal the client only sees **pictures** of the drawing, never its running code.

After changing one of the checks, `site-ideas.mjs` or the template's `lead-form.js`, run `node scripts/build-drawing-tools.mjs`: the artist gets the same checks packed into one file, and `scripts/test-drawn-sites.mjs` fails when it is out of date.

## Settings (function secrets, typed by the owner, never in chat or source)
| Name | What |
|---|---|
| `SITE_DESIGNER_ENABLED` | `true` turns it on; anything else answers "off" (503) |
| `SITE_DESIGNER_PORTAL_URL` | the portal's address, the only site that may call it |
| `NXQ_AI_MODEL_PROVIDER_URL`, `NXQ_AI_MODEL_PROVIDER_TOKEN`, `NXQ_AI_MODEL_PROVIDER_PROTOCOL` | the same AI settings the site planner uses (`docs/PLUG_IN_CHECKLIST.md`); the protocol must be `anthropic_messages`. The drawing room uses the same key and always `api.anthropic.com` |

The models are fixed in `_shared/ai-prices.mjs` together with their prices, because the money limit is worked out from both: Opus 5.6 for the ideas, the drawing and the second look, Haiku 5.5 for the questions. The limits are in `_shared/design-parts.mjs`.

## Switching it on (every step is gated)
1. Migrations from drafts 54 (allowance) and 62 (where drawings are kept).
2. The owner sets the allowances on /owner/billing. A drawing is held at its highest cost first, so the first month has to be larger than that, or nobody can start one.
3. Functions deploy with this function and the changed `prepare-build-plan` and `build-business-website`, still switched off.
4. The settings above, then two or three real test clients: look at the drawings, the real cost and how long it takes. Until then all three are guesses.
5. `siteDesignerOn = true` in `src/lib/siteDesignerConfig.ts`, then a site deploy.

## Known limits
- The drawing goes on when the page is closed, but it is only checked and collected when the client comes back.
- An AI call that broke off is counted at its highest possible cost.
- Stores and booking pages do not read the drawing yet. The services, contact, legal, service and town pages take its colors and lettering, not its scene.
- Speed is measured on a computer without a graphics chip, not on a real phone.
- The older designer that mixed fixed patterns and layouts is still in the code (`site-background.mjs`, `site-sections.mjs`, most of `ai-designer.mjs`); nothing uses it for a new design.
