# Agent team (owner decision, 2026-12-21)

One **head** agent (the main chat, Opus) plans, hands out work, reviews it, commits and pushes, and does every gated step with the owner. Four **helpers** (all Opus, owner's choice) live in `.claude/agents/` and are started by the head for one task at a time. Every helper reads `CLAUDE.md` automatically, so the hard stop-and-ask gates apply to all of them.

| Helper | Does | Never |
|---|---|---|
| `architect` | Read-only audits of the repo and live staging (Supabase read-only connector) | Edits files; reads secret values or contact data |
| `backend` | Draft migrations with sidecar tests and planted-bug checks | Writes into `supabase/migrations/`; applies or deploys anything |
| `frontend` | Screens in `src/` following `DESIGN.md`; applies parked patches when their migration is live | Calls draft-only database functions from `src/` |
| `janitor` | Small clean-up passes (dead code, duplicate docs) | Deletes anything without an owner-approved list; touches migrations, workflows or files a parked patch edits |

## How work flows

1. The owner says what they want (or "continue").
2. The head splits it into tasks and sends each to one helper with a clear scope.
3. The helper hands back: files changed, checks run with exact results, doubts. Helpers do not commit.
4. The head reviews, runs `npm run test:ci-parity`, commits and pushes to the safe branch, and reports to the owner.
5. Anything gated (migration apply, deploy, external service, secrets, billing, deleting files) stops for the owner's explicit yes, exactly as before.

Only the head pushes, and only to the one safe branch. Separate parallel cloud sessions would need a branch per session, which needs a new owner rule first.

## Commands the owner can type

- `/audit` (optionally with a scope, for example `/audit booking`): architect audit; full findings to the owner in chat, a safe summary in `docs/AUDIT_SUMMARY.md`.
- `/janitor` (optionally with a topic): one clean-up pass from the queue below.

## Audit findings: where they go

The repo is public. Detailed findings, above all security ones, go to the owner **in chat only**. The repo gets a safe summary without step-by-step weaknesses (CLAUDE.md public-repo rule).

## Janitor queue

- [ ] Docs: merge the overlapping handoff docs (`HANDOFF_FOR_NEW_CHAT.md`, `NEW_CHAT_HANDOFF.md`, `OWNER_RETURN_CARD.md` and others) into `NXQ_RUNTIME_HANDOFF.md`, archive the rest (owner approves the list first).
- [ ] Docs: propose an archive list from `docs/INDEX.md` (oldest, 0 mentions first).
- [ ] CSS: 8 style files (about 9,200 lines); find rules no page uses.
- [ ] `src/lib`: exports nothing imports.
- [ ] `scripts/`: one-off scripts nothing runs.
