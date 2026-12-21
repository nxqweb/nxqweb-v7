# Draft: check-public-form (bot protection for booking, store orders and store requests)

Finished, tested source that is NOT deployed and NOT in `supabase/functions`. The website asks it right before one of these forms is sent; it answers yes (with a one-use pass) or no.

It checks the hidden box, the bot check (Cloudflare Turnstile, only when its key exists) and how much this visitor has already sent, and records what it stopped for the client's Shield tab. It never receives names, emails or messages.

**Fails open on purpose:** if this function or the bot-check service is down, the forms keep working, and the database's own limits (migration 323) still apply. Only after `require_form_pass` is turned on does a form without a pass get refused.

Tests: `scripts/test-form-guard.mjs` (offline) and the regression test of migration 323.

## Adopting (every step is gated)
1. Apply migration 323 (promoted from draft 36). Then open `/rest/v1/rpc/public_form_guard_status` once with the public key: it must say `visitor_address_seen: true`.
2. Copy this folder to `supabase/functions/check-public-form/`, add `entry("check-public-form", false, "public-form-check")` to `scripts/edge-function-manifest.mjs` and `[functions.check-public-form]` with `verify_jwt = false` to `supabase/config.toml`, flip the "still only a draft" check in `scripts/test-form-guard.mjs`, run CI parity, deploy the functions.
3. Set `formGuardOn = true` in `src/lib/formGuard.ts` and deploy the site.
4. Bot-check keys (owner): make a Turnstile widget for the portal's own address, put the secret in the function secret `NXQ_FORM_CHECK_SECRET` and the public site key in the site's build setting `VITE_TURNSTILE_SITE_KEY`, then redeploy both.
5. Only when step 4 works: turn on `require_form_pass` in `nxq_shield_config` (its own small approved migration), and the CAPTCHA switch in the Supabase Auth settings with the same secret, so signup, login and password reset need the check too. The screens already send the token. Turning the Auth switch on before the site has the key locks everyone out.
