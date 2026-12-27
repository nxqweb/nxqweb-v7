# The AI switch: Claude, or an AI of our own

Every feature that uses an AI asks one file which AI to use: `supabase/functions/_shared/ai-provider.ts`. No feature has an address, a key or a provider's language of its own.
Settings are typed by the owner in Supabase, Edge Functions, Secrets. Never in chat, files or logs.

## Claude (the default)
| Secret | Value |
|---|---|
| `NXQ_AI_MODEL_PROVIDER_TOKEN` | the key from the Claude Console, with a monthly limit set there first |

That is all. The address and the models are picked by themselves: Sonnet 5.6 for sorting change requests, website plans, sales drafts and visitor questions, Haiku 5.5 for sorting spoken products, Opus 5.6 for the site designer.
Leave the three settings below empty.

## An AI of our own, later
| Secret | Value |
|---|---|
| `NXQ_AI_MODEL_PROVIDER_URL` | its full address, for example `https://ai.example.com/v1/chat/completions` |
| `NXQ_AI_MODEL_PROVIDER_TOKEN` | the key that server asks for (not the Claude key) |
| `NXQ_AI_MODEL_PROVIDER_MODEL` | the name of the model on that server |

To go back to Claude: empty the address and the model name, and put the Claude key back. No code change and no deploy, either way.

What that server needs:
- **A public https address on the normal port, with a key.** A home address such as `192.168...` or `localhost` is refused on purpose: the functions run on the internet, and that rule also keeps them out of private networks. A computer at home needs a tunnel with its own web address, and has to stay on.
- **The usual chat language** (`/v1/chat/completions`, as Ollama, vLLM and LM Studio offer it). An address ending in `/messages` is spoken to like Claude. `NXQ_AI_MODEL_PROVIDER_PROTOCOL` (`openai_chat_completions` or `anthropic_messages`) is only for a server where the address does not tell. The first name is just what that common format is called; nothing goes to OpenAI.
- **An answer within the time limit:** 18 seconds for a visitor's question, 20 for a sales draft, 30 for a change request, 45 for spoken products, 60 for a website plan.
- **A model that can keep to a given JSON shape.** Small models often cannot. A wrong shape is never used: the feature falls back to its answer without AI.

## What stays the same with every AI
- One call per run, no loops, a time limit and an output limit (`scripts/test-ai-loop-stops.mjs`).
- Allowances, monthly caps and the emergency stop. An AI of our own is counted at our usual Claude prices, so the limits keep working; the numbers are then not a real bill.
- Spam and trick checks before the AI, and the checks on what it wrote after it.

## What works with Claude only
- The site designer (`docs/drafts/functions/design-client-site`): it draws in a room on Claude's side. With an AI of our own it is off, and that key is never sent to Claude.

`NXQ_LOCAL_AI_ADAPTER_*` and `NXQ_AI_PROVIDER_ROUTE` are not part of this switch: they are an older path for testing website plans on staging, and never run on the live site.

## Before trusting a new AI
Offline tests prove the translation, not the quality. On staging, with made-up clients: `prove_business_build_plan_ai`, then about ten change requests, thirty visitor questions and ten spoken product lists, reading every answer.

Tests: `npm run test:ai-switch`, `npm run test:ai-protocols`, `npm run test:ai-loop-stops`, `npm run test:site-assistant-ai`.
