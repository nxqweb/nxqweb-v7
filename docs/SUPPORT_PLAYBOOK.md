# Support playbook: what to do when a client needs something (written 2026-12-08)

Everyday cases only. For big incidents (a leaked key, a defaced site, lost data) use `docs/ROLLBACK_AND_EMERGENCY_PLAN.md` and `docs/BACKUP_AND_RESTORE.md`. Owner screens named here exist in the app under `/owner/...`; a card that is new may need the next site deploy before it shows (see `docs/PLUG_IN_CHECKLIST.md`).
Rules that always apply: answer honestly; never promise a response time, uptime, sales or results; never invent a reason, a review or a number; secret values never go in a message, screenshot or ticket; when unsure, say "let me check and come back to you" and then do.

## What clients can solve by themselves first
Help on every client page answers about 50 common questions right away (`supabase/functions/_shared/help-answers.ts`), and offers a person for the rest. If the same question reaches you twice, add its answer there. A message that starts with `[Assistant question]` names the page the client was on and what Help already told them.

## Who sees what
| Where | What it is for |
|---|---|
| `/owner/exceptions` (Exception center) | Everything that needs a human: blocked jobs, failed builds, redesign requests waiting for approval, flagged payments. Start every working session here. |
| `/owner/automation-health` and `/owner/providers` | Is the machinery healthy: the workers, and each outside service (email, file scanner, AI, payments). |
| `/owner/billing` | A client's billing state and linking a payment customer to a client. |
| `/owner/files` | A client's uploads and their security-scan result. |
| `/owner/client-lifecycle` and `/owner/production-status` | Where a client is in the journey and what is live. |

## Cases
| A client says | Look at | Do |
|---|---|---|
| "I can't sign in / I never got the email" | Provider health (email); ask them to check spam and the address they used | Have them try the sign-in page again with the exact address they signed up with. If email delivery is red on the provider screen, tell them plainly that email is having trouble and you will follow up. Do not give out or reset anything by chat. |
| "I sent my website request and nothing happened" | Exception center for their job; their setup request in the portal | If it is waiting for you, read it and approve or ask for more info (use "more info" instead of guessing). If a job failed, read the reason shown; retry only what the screen offers. |
| "I want to change my site" | Their change request in the portal and the Exception center | Small wording or link changes go through a change request. A new look is a redesign request: it needs your approval before it rebuilds. Tell them what will change before it does. |
| "My site is down / looks broken" | Automation health and the client's maintenance checks; open the live site yourself on a phone | If it is broken for everyone, treat it as an incident (`ROLLBACK_AND_EMERGENCY_PLAN.md`). If it is only their browser or a cached page, say so kindly and ask for a screenshot. Never edit live files by hand. |
| "The contact form isn't sending" | Their site's lead settings and the Exception center | Check that leads are switched on for the site and test one yourself. If a rebuild is needed it goes through the normal build and your approval. |
| "My upload is stuck / blocked" | `/owner/files` for the file's security status | "Scanning" is normal for a short time. "Blocked" means the scanner flagged it: do not open or release it; ask for a fresh export from the original, or a different file. |
| "I was charged / I want a refund / my card failed" | `/owner/billing` and the payment provider's dashboard | Look before you answer. Refunds and cancellations are done by you in the payment provider, never promised in chat before you have seen the payment. Then confirm what you did. |
| "It says I reached my limit" | Their usage on the owner screens | Each plan has monthly limits that reset at the start of the month. Explain the limit and when it resets; raising a limit is your decision, made on purpose, not in the moment. |
| "Can you add [a big new feature]?" | Nothing to check | Be honest about what exists today. Write the request down for later; do not promise a date. |
| "I want to cancel" | Their billing state | Thank them, confirm what happens to their site and data under the written terms (send the terms, do not answer from memory), then do it in the payment provider and confirm in writing. |

## After every case
1. Reply to the client in plain words: what you found, what you did, what happens next.
2. If it was a platform problem (not a one-off), add one line to `docs/NXQ_RUNTIME_HANDOFF.md` so the next session knows.
3. If it happened twice, it is a bug or a missing feature: write it down instead of fixing it by hand each time.

## Keep calm checklist (when several things go wrong at once)
Stop. Open the Exception center and read it top to bottom. Fix what blocks paying or active clients first. Tell affected clients one honest sentence ("we are looking into it"). Never make a gated change (database, deploys, keys) in a hurry; those need the written approval steps in `CLAUDE.md`.
