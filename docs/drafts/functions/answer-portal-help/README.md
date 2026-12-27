# AI answers in the client's Help window (built 2026-12-27, switched OFF)

Help on every client page answers from a prepared list first: free, instant, no AI (`supabase/functions/_shared/help-answers.ts`). Only when the list has no sure answer, and only when this is switched on,
one AI call writes a short reply from that same list and a few states of the client's own account ("your store is not open yet"). If it is not sure, the client sends the question to a person with one press.
No real AI has been called yet: everything was tested with a pretend one.

## What protects it
- It knows the prepared answers and states of this one account. No names, emails, amounts, messages or other clients. Emails and long numbers in a question are taken out first.
- It can only talk: no tools, nothing is changed, ordered, refunded or sent. Things only a person can do are handed over.
- Its reply is checked by plain code (`checkReply()`, shared with the website chat): every number, link and promise has to stand in the facts it named. Otherwise the client never sees it. The button under a reply comes from our list, not from the AI.
- Limits per client: 4 a minute, 12 an hour, 20 a day, the same question twice an hour. For everybody together: 200 an hour, 1,000 a day. One question is one call, never a second try.
- Terium pays for it, not the client's own AI allowance. The money is held under the platform's monthly limit before the call, and the emergency stop works for it too.
- Questions and answers are not stored or logged.

## Switching it on (each step needs the owner's yes)
No database change is needed.
1. Move this folder to `supabase/functions/answer-portal-help` and add it to `scripts/edge-function-manifest.mjs` ("client-jwt") and `supabase/config.toml` (`verify_jwt = true`). Then `deploy_functions`. While the settings below are missing it answers "off".
2. The owner types these into the Supabase function settings, never into chat or files: `NXQ_AI_MODEL_PROVIDER_TOKEN` (the one AI key, `docs/AI_SWITCH.md`), `PORTAL_HELP_PORTAL_URL` (the address of the portal), and last `PORTAL_HELP_AI_ENABLED` = `true`.
   Optional: `PORTAL_HELP_AI_MODEL` (default `claude-sonnet-5-6`; `claude-haiku-5-5` is the cheap one; any other model is refused because its price is unknown), and `PORTAL_HELP_STAFF_LOGINS_ON` = `true` once staff logins are on.
3. `portalHelpAiOn = true` in `src/lib/portalHelpConfig.ts` and one site publish.
4. Before real clients: about 40 real questions as a test client, reading every reply. Compare the bill with the counter.

To stop it at once: remove `PORTAL_HELP_AI_ENABLED`. The prepared answers keep working.

Tests: `node scripts/test-portal-help-ai.mjs`, `node scripts/test-portal-help.mjs`, `npm run test:ai-loop-stops`, and in a browser `scripts/manual/portal-help-e2e.mjs`.
