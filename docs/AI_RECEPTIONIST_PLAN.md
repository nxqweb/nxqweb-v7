# NXQX AI Receptionist: plan (written 2026-12-02, plan only: nothing built, nothing bought, nothing applied)

> **State 2026-12-27: built, tested with pretend calls, switched off.** The parts: the server side and its plug-in list (`docs/drafts/functions/receptionist-call-webhook/README.md`), the client's calendar
> (`docs/drafts/functions/calendar-connect/README.md`), database drafts 60 and 84, the client's setup steps (`/client/receptionist?part=setup`), and the owner's list on `/owner/ready-to-open`. The text below is the first plan.

Owner goal (restated 2026-11-26): NXQX runs a business's whole digital life as one ecosystem. The AI receptionist answers the business's phone and links into
the website, the client portal, leads and bookings. Built so that only the provider account and the AI key have to be plugged in.
Decisions already on record: not part of the June launch; extra-minute price is tested later (no price is written here on purpose); a small demo-minutes test spend is
allowed ONLY when the build starts; no provider chosen. Public repo rule applies: no prices, no personal details, no step-by-step description of an unfixed weakness.

## 1. Goal and non-goals
**Goal (v1):** when a customer calls a client's business number, an AI voice greets them, says it is an AI and that the call may be recorded or transcribed,
answers only from what the business wrote down, collects a lead (name, number, reason, urgency), optionally asks for an appointment time, and hands off to a person
when it is unsure. The business sees every call in its portal and every lead in its lead list.
**Non-goals for v1:** taking payments by phone; quoting prices; medical, legal or financial advice; outbound sales calls; texting customers (missed-call text-back is a separate, later piece);
confirming a booking as final (booking stays request-only, like the booking scaffold today); storing audio.

## 2. What already exists and gets reused (verified in the repo 2026-12-02)
| Need | Existing piece | Use |
|---|---|---|
| Leads | `client_leads` (migration 133): source, status, urgency, contact fields, `ai_classification` | A call creates a lead with `source = 'phone'` |
| Appointments | `booking_appointment_requests` (188): request-only, owner replies by hand | A call can create a REQUEST, never a confirmation |
| Global spend cap | `nxq_reserve_platform_usage` and `nxq_finalize_platform_usage` (246): monthly limit, emergency stop, idempotent reservations | Every call reserves cost first; reuse, do not rebuild |
| What the business says | Site assistant answers (migration 278, `docs/SITE_ASSISTANT_PLAN.md`): up to 50 plain-text answers, refuses to guess | The receptionist reads the SAME answers: one place to edit, no second knowledge base |
| What the website says (added 2026-12-15) | The saved website plan (`projects.build_plan`: name, type, area, services and their descriptions, About text, trust points) and, only when the booking page is on and the client has Booking, the booking services, weekly hours, notice and cancellation policy | `knowledge.ts` in the draft folder builds one capped fact list from these plus the answers above, so the receptionist says what the website says. Prices are cut out, no contact person or phone, nothing from another client. Tested by `scripts/test-receptionist-knowledge.mjs` and its control run |
| Refusal rules | Capability rules and the AI routing and guard framework (`capability-rules.ts`, `docs/AI_ROUTING_AND_AUTONOMY_PLAN.md`) | Same refusal list: no prices, no advice, no invented availability |
| Plan gate | Plan and billing gate used by the lead form | A client without the right plan or with billing frozen gets no receptionist |
| Worker pattern | Worker-token functions, heartbeats, provider health | Same shape for the call webhook and a reconciliation worker |

## 3. Call flow (v1)
1. A customer dials the business's NXQX number. The telephony side forwards the call event to one NXQX webhook (signature verified, replay window, idempotent by call id).
2. **Gate, fail closed, before anything costs money:** global switch on, emergency stop off, this client enabled, plan and billing gate passes, monthly minutes left, platform cost reservation granted, concurrent-call limit not hit. Any "no" plays a short fixed message ("please leave a message / call back") or forwards to the business's own number, and stops.
3. The call opens with a fixed disclosure: it is an AI assistant, and the call may be recorded or transcribed. (Strictest-state wording; lawyer review is a launch gate for this feature.)
4. The AI answers from the business's saved answers and business facts only. If the caller asks for a price, advice, or availability it does not have, it says so and offers a callback. If it is unsure twice, or the caller asks for a person, or the words suggest an emergency, it hands off (forward to the business's own number, or take a message marked urgent).
5. It collects: name, callback number, reason, urgency, and (optional) a preferred time. It reads back what it heard and asks the caller to confirm.
6. The call ends (hang-up, hand-off, or hard time limit). The provider sends a final event with duration and cost.
7. NXQX records the call, adds the minutes to the client's counter, finalizes the platform cost reservation with the real cost, creates the lead (and the booking REQUEST if one was asked for), and shows it in the portal.
8. A reconciliation worker closes calls that never sent a final event (marks the call "unknown end" and alerts the owner). Its cost reservation is deliberately left HELD, not released, because the provider may have charged; the owner settles it after reading the provider's usage page. (Changed while building, 2026-12-02: the first draft of this plan said "release".)

## 4. What a call records (draft data model, one new table family)
- **Settings per client** (starts OFF, fails closed): enabled, greeting name, hand-off number, business hours rule, monthly minute cap, per-call time limit, urgent keywords, language. Edited in the portal; the minute cap can only be RAISED by the owner.
- **Call record:** client, provider call id (unique), started and ended, duration, outcome (`lead_created`, `booking_requested`, `handed_off`, `message_left`, `blocked_gate`, `no_answer`, `error`), a short summary, the lead id, the booking request id, cost in cents. The caller's number is stored once, on the lead, never repeated in logs.
- **Transcript:** OFF by default; if the business turns it on, text only, with a retention period (default short), deleted by a scheduled job and on the client's request. **Audio is never stored by NXQX in v1.**
- **Minutes ledger:** append-only rows (call id, minutes, month) so the cap, the client's counter and the invoice story are all one source of truth.
- Everything service-role-write, owner-read-all, client-read-own (the same RLS shape as the add-on packs and checkout drafts).

## 5. How it links into the rest of NXQX
- **Portal page "My calls":** list of calls with outcome, summary, minutes used this month versus the cap, a "hand-off number" field, an on/off switch, a "test the greeting" button that does NOT place a real call, and a plain "turn it off now" action.
- **Leads:** the call's lead appears in the existing lead list (source phone); the owner's lead dashboard and monthly report count it with no extra work.
- **Bookings:** a requested time creates a booking REQUEST for the owner to answer, never a confirmation.
- **Website:** one line the build can add ("Call us any time, an AI assistant answers when we cannot"), only when the receptionist is live and enabled for that client (the promise-audit rule: nothing says it is live until it is).
- **Owner portal:** a receptionist health row (calls today, minutes this month across clients, failed calls, last reconciliation) and the exception center gets "call ended unknown" and "cost reservation stuck" items.

## 6. Safety rules (each one gets a test that fails when the rule is broken)
1. Disclosure first: no content before the AI-and-recording line; the line cannot be switched off.
2. The AI only repeats what the business wrote. It never states a price, a guarantee, availability, a medical, legal or financial opinion, or a promise to arrive.
3. Emergency words (set per business) hand off at once; the AI never tells the caller to wait.
4. Anything the caller says is treated as untrusted text: it cannot change the AI's instructions, switch the hand-off number, reveal other callers, or trigger an action beyond "collect a lead" and "request a time" (prompt-injection rule).
5. No personal details in logs, error text or alerts; the secret key and any phone-provider token never appear in results, URLs or errors.
6. Robocalls and floods: per-number and per-client call limits, a per-call time limit, and a concurrent-call limit; a blocked call costs nothing.
7. Opt-out and deletion: a caller can say "delete my information"; the lead and record are flagged for the owner, and the client's data-request flow handles the rest.
8. QA-only and denied, archived or dormant clients can never have a receptionist.

## 7. Hard off switches and spend caps (layers, outermost first; any layer can stop a call before it costs money)
| Layer | What it stops | Who controls it |
|---|---|---|
| 1. Code switch `NXQ_RECEPTIONIST_ENABLED` (default off) | The whole feature: the webhook answers "switched off" and the telephony side plays the fixed message | Owner, as a function setting |
| 2. Owner switch in the database (default off) | Same, without a deploy; reversible in one click | Owner |
| 3. Platform emergency stop and monthly platform cost limit (existing) | Every platform-paid operation | Owner |
| 4. Per-client enabled flag and plan and billing gate | One client | Owner and the client |
| 5. Per-client monthly minute cap, hard stop | One client's usage; visible counter in the portal; stops at the cap, never "soft" | Owner raises it; client cannot |
| 6. Per-call time limit and per-call cost reservation | One runaway call | Fixed in code, settable by owner downward only |
| 7. Concurrent-call and per-number limits | Floods | Fixed in code |
| 8. Provider-side spending limit (set in the provider's own account) | A bug on our side | Owner, by hand, a plug-in-day step |
Fail closed everywhere: if any check cannot be completed (database down, reservation error), the call gets the fixed message or forwards to the business's own number; it is never answered "just in case".

## 8. Provider options (decision for the owner; nothing is signed up for; facts below are general knowledge and UNVERIFIED, read each provider's current docs and terms before deciding)
| | Option A: all-in-one voice-AI vendor | Option B: telephony vendor + AI model key + NXQX runs the conversation | Option C: start smaller: missed-call text-back or voicemail-to-lead first |
|---|---|---|---|
| Idea | One vendor supplies the number, the voice, the AI and call events; NXQX supplies rules, data and the webhook | A phone vendor supplies numbers and call media; NXQX holds the AI conversation with the AI key it already plans to use | A number plus voicemail transcription that creates a lead; no live AI voice yet |
| Plug-in effort | Lowest: an account, a key, a webhook | Highest: real-time audio handling is the hard part | Low |
| Control over wording, safety, cost | Medium: depends on what the vendor exposes | Highest | High |
| Cost shape | Per-minute, one bill, harder to predict | Telephony minutes plus AI usage, two bills | Lowest |
| Fit with "only plug in keys" | Best | Needs more build time first | Good, but it is not the receptionist |
| Main risks | Lock-in; vendor safety features differ; recording-consent wording is partly theirs | More to build and to keep secure | Does not meet the goal on its own |
**Claude's recommendation:** build the NXQX side behind a provider-neutral adapter (a small interface: "call started", "call ended", "say this", "hand off") so the choice of A or B stays open and a pretend provider can prove everything now. Pick the vendor later, after reading current docs and terms and doing the small demo-minutes test the owner already approved.

## 9. What gets built now (free, local, parked as drafts; nothing gated until adoption)
1. `docs/drafts/migrations/14_ai_receptionist.sql` (+ sidecar test): settings, call records, minutes ledger, service-role-only functions: `nxq_receptionist_gate` (all checks in section 7 in one call, fails closed), `nxq_receptionist_start_call`, `nxq_receptionist_finish_call` (writes the call, the lead, the booking request, the ledger row, finalizes the cost), `nxq_receptionist_expire_stuck`, plus owner-only switch and cap functions.
2. `docs/drafts/functions/receptionist-call-webhook/`: the pure core (gate order, outcome mapping, summary and lead builder, injection-safe text handling, disclosure rule) with every outside thing injected; a provider adapter interface and a PRETEND provider; a thin handler (503 unless both switches are on; signature check; replay window; idempotent).
3. `scripts/test-receptionist.mjs` and a control run that breaks each safety rule one at a time and demands the test goes red; SQL control runs in the local full-schema harness.
4. The portal page "My calls" and the owner health row are NOT built in this pass (they call functions that exist only in the draft, so they would wait as a parked patch).

## 10. Gates and plug-in day order (every step needs the owner's explicit go in chat)
1. Owner decisions in section 11. 2. Lawyer read of the disclosure wording and retention (a launch gate for this feature, not for the June launch). 3. Promote draft 14 to a real migration; guarded staging apply (validate first; the owner types the phrase and clicks Approve).
4. Adopt the function (manifest entry, config, CI parity) and a guarded deploy. 5. Provider account in TEST or demo mode, the provider's own spending limit set by the owner, keys entered by the owner by hand as function secrets (names only in chat). 6. Demo-minutes test on a non-QA staging client, read the call record, the ledger and the cost reconciliation. 7. Only then consider a real client; production stays off until every launch check is ready. Rollback: set the code switch off, or the database switch off.

## 11. Open owner decisions
1. Provider direction: A (all-in-one), B (telephony plus own AI), or C (smaller first step). Claude's recommendation is the neutral adapter now (no choice needed to start building), then A for the demo test.
2. Fair-use cap: included minutes per client per month before the hard stop (a number for the owner to set; none is written here).
3. Transcripts: off by default (recommended), and the default retention period if a business turns them on.
4. Hand-off behaviour: forward to the business's own number (recommended), or take a message only.
5. Which plan includes it, and whether it needs its own capability level (it belongs with the strictest capability level, same as other customer-facing AI).
6. Who is the first test client (a non-QA staging client the owner picks).

## 12. Honest limits
Nothing here touches a phone network. A pretend provider proves our rules, ordering and cost control; it does NOT prove call quality, latency, accents, background noise, the vendor's recording-consent behaviour, or carrier rules. Those are only learned in the demo-minutes test, and the lawyer read comes before any real caller.
