# AI answers for the "Ask a question" button (built 2026-12-25, switched OFF)

A visitor asks something on a client's website. The business's own written answers come first and are free. Only when none fits, and only for a client who switched AI answers on, an AI
writes a short reply from that one business's public facts, or the visitor is shown how to reach a person. No real AI has been called yet: everything was tested with a pretend one.

## Where it is
| Part | File |
|---|---|
| The rules: what the AI may know, tricks, spam, limits, cost, checking the reply | `supabase/functions/answer-site-question/ai-core.ts` |
| Wiring to the database and the AI | `supabase/functions/answer-site-question/ai.ts` (used by `index.ts`) |
| The client's switch, rules box and counts | draft `56_site_assistant_ai.sql`, `src/lib/siteAssistantAi.ts`, `src/components/AssistantAiPanel.tsx` |
| The money | draft `54_ai_allowance_per_plan.sql` (one allowance per client for every AI feature; there is no second counter) |
| The chat on the site | `templates/*/assistant.js` |

## What protects it
- **Only this business.** The AI gets one business's public facts and the question. It has no tools and no other client's data, so there is nothing to trick out of it.
- **The reply is checked, not trusted.** It must name the facts it used, and every number, link and promise in it must stand in them. Otherwise the visitor gets the business's own "not sure" message.
- **Spam and tricks** never reach the AI, use up the visitor's day quickly, and stay out of the client's list of unanswered questions.
- **No loops.** One question is one AI call at most: no second try, no tools, and the AI never sees its own earlier replies or writes first. Then limits per visitor (4 a minute, the same question twice an
  hour, 10 an hour, 25 a day) and per site (60 an hour, 400 a day). `scripts/test-ai-loop-stops.mjs` checks every function of ours that calls an AI, and fails for a new one that lacks its stops.
- **The bill.** The most a call can cost is held before it runs. No hold, no call. Visitors can use at most half of the client's allowance, the rest stays free for the client's own changes.
- **Privacy.** Emails and long numbers are taken out before the question goes to the AI. Questions and answers are not logged; only counts are kept.

## Switching it on (each step needs the owner's yes)
1. Apply draft 54, then the owner fills in the amounts. Then apply draft 56. One at a time.
2. `deploy_functions` (`answer-site-question`). Nothing changes for visitors while the settings below are missing.
3. The owner types these into the Supabase function settings, never into chat or files: `NXQ_AI_MODEL_PROVIDER_URL`, `NXQ_AI_MODEL_PROVIDER_TOKEN`, `NXQ_AI_MODEL_PROVIDER_PROTOCOL` = `anthropic_messages`,
   and last `SITE_ASSISTANT_AI_ENABLED` = `true`. Optional: `SITE_ASSISTANT_AI_MODEL` (default `claude-sonnet-5-6`; `claude-haiku-5-5` is the cheap one; any other model is refused because its price is unknown).
4. `siteAssistantAiOn = true` in `src/lib/siteAssistantConfig.ts` and one site deploy: clients see the switch on "My assistant".
5. A client site gets the new chat with its next build.
6. Before real clients: about 30 real questions on a test site with both models, reading every reply. Compare the bill with the counter.

To stop it at once: remove `SITE_ASSISTANT_AI_ENABLED`, or use the platform's emergency stop. The free answers keep working.

## Not covered
- A real number from a fact the AI named, put next to the wrong thing, can still get through. That is why the chat says it can be wrong.
- The wording checks are strongest in English; prices, links and the most common promises are also checked in Spanish.
- To add later: Turnstile as a stronger bot check (part of the Shield work).
- Opening hours come from the booking page only; draft 44 (business facts) can be added as one more source.

Tests: `npm run test:site-assistant-ai`, `npm run test:ai-loop-stops`, the sidecar of draft 56 in `npm run test:local-full-schema`, and by hand `scripts/manual/assistant-widget-e2e.mjs`,
`scripts/manual/site-assistant-e2e.mjs`, `scripts/manual/site-assistant-look-e2e.mjs`.
