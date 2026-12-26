# Store card payments: setup guide (three functions, one shared core)

The source moved to `supabase/functions` on 2026-12-22 (UTC): `store-card-checkout`, `store-card-account`, `store-card-webhook`, and the shared files in `supabase/functions/_shared/store-card/`. It is switched OFF: every function answers "off" (503) until the settings below exist. Shoppers pay by card on a client's store and the money goes straight into **that client's own Stripe account** (owner decision D4, 2026-12-21). The platform never holds the money, never sees a card number and takes no fee from the payment.

| Function | Who calls it | What it does |
| --- | --- | --- |
| `store-card-checkout` | a shopper, no sign-in | makes the order, opens Stripe's own payment page, answers "did it work?", closes the order when the shopper comes back without paying |
| `store-card-account` | the signed-in client | connects their Stripe account, checks it, switches cards on or off, refunds an order (all or part) |
| `store-card-webhook` | Stripe, signed messages only | paid, page ran out, refunded, disputed, refund failed, account disconnected |

`core.ts` holds the rules, `stripe.ts` builds and reads the Stripe calls, `runtime.ts` is the real outside world (settings, database, network). The database rules are in migration 325 (was draft 42).

**What protects the money:** the price comes from the database, never from the page. An order becomes paid only when Stripe's own answer matches the store's account, the exact amount and the currency. The same payment reported twice counts once. A refund retry uses the same key, so it cannot be sent twice. A test account can only make test orders.

**Tests:** `scripts/test-store-card-payments.mjs` (offline, pretend Stripe), the regression test of migration 325, and two browser checks with a pretend backend: `scripts/manual/store-card-e2e.mjs` (shopper) and `scripts/manual/store-card-portal-e2e.mjs` (client). The call shapes were read from Stripe's own documentation, and proven in the Stripe sandbox on 2026-12-22 and 23 (step 5). Lesson: the pretend Stripe cannot notice a setting Stripe has removed, so read Stripe's changelog whenever the pinned version changes.

## Settings (names only; the owner types the values by hand)
| Name | Kind | Meaning |
| --- | --- | --- |
| `STORE_CARD_PAYMENTS_ENABLED` | switch | anything but `true` = every function answers "off" |
| `STORE_CARD_LIVE_MODE_ENABLED` | switch | anything but `true` = real-money keys are refused |
| `STORE_CARD_STRIPE_SECRET_KEY` | secret | the platform's Stripe key for connected accounts |
| `STORE_CARD_STRIPE_WEBHOOK_SECRET` | secret | signing secret of the **connected accounts** endpoint, not the billing one |
| `NXQ_CHECKOUT_RETURN_BASE_URL` | setting, add it if missing (no deployed function used it before these) | the https site address shoppers and clients come back to. A shopper who pays on the client's own published website comes back to `/shop` there instead (`docs/ONE_SITE_PARTS.md`) |

## Adopting (every step is gated)
1. DONE on staging 2026-12-22 (UTC): migration 325 applied (run #352). Repeat for production. Nothing changes for any store until a client connects Stripe.
2. Owner, in Stripe: sign up as a Connect platform and create a **sandbox** (the older test mode does not support the account type used here). If the first connect answers that Accounts v2 is not enabled, turn it on in the Connect settings.
3. DONE in the source 2026-12-22 (UTC): the functions are in `supabase/functions`, the manifest and `supabase/config.toml` (sign-in required for account only). DEPLOYED to staging switched off the same day (run #356; each one answered "off"). Repeat the deploy for production.
4. DONE on staging 2026-12-22 (UTC): settings saved and switched on in test mode; checked from outside (all three functions answer, test key accepted by our own check, unsigned messages refused). For production, the owner does in Stripe: add a webhook endpoint for events from **Connected accounts** (not "Your account"), payload **Snapshot** (not Thin: the function reads the full event), pointing at `store-card-webhook`, with exactly these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `refund.failed`, `account.updated`, `account.application.deauthorized`. (`charge.dispute.closed` and `account.updated` were added to this list on 2026-12-23: the staging endpoint still needs those two ticked by the owner, now that migration 328 (draft 48) is applied and the functions are deployed, run #371.) Then type the two secrets and the return address by hand, and the first switch last.
5. Prove it in the sandbox with a throwaway NORMAL test client (QA-only clients are refused by design; never a real client's store): connect, pay, decline, walk away from the payment page, let the page run out, part refund, full refund, disconnect. Read the orders each time. **Staging, 2026-12-22 and 23:** everything passed except disconnect, which is saved for last (connecting again needs the whole sign-up; only the platform can remove the account, and it is unproven that Stripe then tells us).
6. Only then: real keys, a second webhook endpoint for real money, and `STORE_CARD_LIVE_MODE_ENABLED`. A client who connected in the sandbox connects again with their real account.

## Known limits
- New Stripe accounts are made for the United States only.
- Cards, Apple Pay and Google Pay only. Link is switched off for each payment page (`wallet_options[link][display]=never`), because Stripe brings Bank and Klarna in through Link and has no switch for those two alone. To bring Link back, remove that one line in `_shared/store-card/stripe.ts` and deploy the functions. No tax line: a store's prices are what the shopper pays, plus shipping.
- One order holds its items for up to 1 hour 45 minutes while the shopper pays (45 minutes for the page, 60 to spare).
- The page asks `check-public-form` before a card order too, and this function has its own limit per visitor. When `require_form_pass` is turned on later (migration 323), the pass must also be checked inside `store-card-checkout`, because orders made by a server function skip the database's own pass check.
