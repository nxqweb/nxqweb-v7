# Draft: AI receptionist call webhook (plan: `docs/AI_RECEPTIONIST_PLAN.md`)

Finished, tested source that is NOT deployed and NOT in `supabase/functions`. It has never talked to a phone network or an AI provider. It is the Terium side of the receptionist,
built behind a provider-neutral adapter so the owner's provider choice (plan section 8) stays open. A PRETEND provider proves every rule offline.

## What it does
1. The voice provider sends a signed event to one webhook. The signature is verified BEFORE the body is parsed; old and future timestamps are refused; the body size is capped.
2. **Call started:** code switch, cost estimate configured, then the database gate and insert in ONE locked step (owner permission, plan and billing, minute cap, live-call limit, flood limit),
   then the platform cost cap (`nxq_reserve_platform_usage`). Only if every step says yes does the AI get its instructions: the disclosure first (fixed, cannot be switched off), the fixed rules,
   the business's saved answers as a marked block of information, the time limit and the emergency words. Any "no" answers a fixed message; "minute cap used up" and "busy" forward to the business's own number.
3. **Call ended:** the call is recorded (lead, optional booking REQUEST, minutes ledger) and only then is the cost settled, never above what was reserved. Overruns, unknown costs and missing reservations raise owner alerts with ids and numbers only.
4. **Stuck calls** (worker token): calls with no end event are closed and the owner is alerted; their cost reservation is deliberately left held until the owner checks the provider's usage page.

## Files
| File | Purpose |
|---|---|
| `provider.ts` | The adapter interface, the PRETEND provider (HMAC signature, replay window) and the registry (only `pretend` can be selected today) |
| `core.ts` | All the rules, pure, with every outside call passed in |
| `guard.ts` | Stops inside a call (2026-12-25): silence, the same words again and again, too many turns, another machine on the line, one hand-off per call. The vendor adapter must call it on every turn |
| `telnyx.ts` | The adapter for one real phone company (2026-12-25), written from its public API description. NOT in the provider list, so it cannot be selected |
| `knowledge.ts` | What the receptionist knows: the website plan, the business's own answers and (only when open) Booking, as one capped fact list; prices cut out (2026-12-15) |
| `index.ts` | The thin Edge handler. 503 unless `NXQ_RECEPTIONIST_ENABLED` is `true` |
| `docs/drafts/migrations/14_ai_receptionist.sql` (+ `.test.sql`) | Settings, numbers, calls, append-only minute ledger and the service-role, owner and client functions |

Tests: `npm run test:receptionist` (`scripts/test-receptionist.mjs`, also in `npm run test:store`), the control run `npm run test:receptionist-control`, and the database test inside `npm run test:local-full-schema`.

## Added 2026-12-25 (needs draft 60 in the database)
- A call the phone company marks as spam is recorded and refused before anything is spent (`spamLikely` in the event, `nxq_receptionist_note_spam`).
- A caller who comes round again is answered but never passed on a second time; the assistant is told that nobody can be reached.
- Extra questions from a fixed list (`ASK_FOR`), and a rule never to ask for card numbers, passwords or ID numbers.
- For the real adapter: set the provider's own silence and length limits as well (a second stop that does not depend on our code), and switch the provider's recording and data keeping off.

## The real phone company adapter (`telnyx.ts`, 2026-12-25)
Tested with made-up events only (`scripts/test-receptionist-phone.mjs`); every order it sends was also checked against the company's published API file once. It has never talked to the real service.
- **How it differs from the pretend one:** events are signed with the company's own key (`NXQ_RECEPTIONIST_WEBHOOK_SECRET` then holds its PUBLIC key), what to do goes out as separate orders (`NXQ_RECEPTIONIST_PROVIDER_KEY`), and the price of a call arrives in a later event. Until then the cost reservation stays held.
- **Turned away without picking up** (costs nothing): spam, a reached cost stop, an unknown number. Other refusals are spoken.
- **Every turn** the whole conversation is played through `guard.ts` again, and the minutes left are checked. The stored assistant has its own time and silence limits as a second stop.
- **Settings are code:** `assistantSetup` is the body for the one stored assistant (no recording, nothing kept, Claude only). The phone app itself needs call price events switched on and a limit on calls at once.

### First test calls (company phone only, after the owner's yes): what only a real call can prove
1. With keeping switched off, do the words still arrive in the end-of-conversation event? If not, the business gets the caller's number and "please call back" instead of the message.
2. What the hand-off tool is called in that event (we look for the word "transfer"), and that a caller who was put through is not cut off.
3. That a spam mark arrives, and in which field.
4. That the price event includes the assistant's minutes. The minutes of a caller who was put through are on a second leg and are NOT counted against the reservation yet.
5. That silence, repeated words and the time limit really close the line.

## Decisions made while building (change any of them)
- **Plan gate for now:** `client_feature_access(client, 'lead_capture')`, the same gate the site assistant uses. A real `ai_receptionist` entitlement needs its own migration and a plan decision (plan section 11, item 5).
- **Cost refused means a fixed message, not a forward.** Forwarding still costs phone minutes, and the cost cap exists to stop spending.
- **Stuck calls keep their cost reservation** (the plan first said "release"; holding is the safe side because the provider may have charged).
- **No transcript and no audio are stored in this draft.** Transcripts stay off until the owner decides retention (plan section 4).
- **Booking:** a REQUEST is created only when the client has exactly one booking workspace and a future time was asked for; otherwise the lead carries the requested time in a note.
- Caller numbers are not stored on the call row (only a one-way digest used for flood limits); the number lives once, on the lead.

## Adopting (every step is gated: needs the owner's explicit go in chat)
1. Owner decisions (plan section 11) and the lawyer read of the disclosure wording and retention.
2. Promote draft 14 to a real migration (number on approval; drafts 05 and 13 are waiting too); guarded staging apply (validate first; the owner types the phrase and clicks Approve).
3. Copy this folder to `supabase/functions/receptionist-call-webhook/` (without test-only files), add the manifest entry and `[functions.receptionist-call-webhook]` with `verify_jwt = false` (the provider signs the request instead), write the real provider adapter, flip the "still a draft" checks, run `npm run test:ci-parity`.
4. Guarded deploy.
   Then add the adapter to `providers` in `provider.ts` (one line, with the stored assistant's id and this function's address) and change the two "cannot be selected" checks.
5. Plug in (owner, by hand, test or demo mode only): the provider account and its OWN spending limit, function secrets `NXQ_RECEPTIONIST_WEBHOOK_SECRET` and the provider key, settings `NXQ_RECEPTIONIST_ENABLED`, `NXQ_RECEPTIONIST_PROVIDER`, `NXQ_RECEPTIONIST_ESTIMATED_CENTS_PER_MINUTE`; then the owner switch, one number, one test client, a minute cap. No value goes in chat, files or logs.
6. Demo-minutes test on a non-QA staging client; read the call record, the ledger and the cost reconciliation. Roll back by switching the code switch or the owner switch off.

## NOT built
Outbound calls, texting, transcripts. Nothing here is deployed or switched on.
