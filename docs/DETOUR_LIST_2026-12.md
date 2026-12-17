# Detour list (things the owner wants to do AFTER the current booking thread; started 2026-12-14)

Nothing here is started or approved. Each item that touches a gated area (migrations, deploys, outside services, secrets, money) needs its own explicit approval, as in `CLAUDE.md`. No prices or money figures live in this public repository: those are decided in chat.

## 1. Backgrounds and logos for new clients (raised 2026-12-14)
- **Question:** when a new client has no background, how do we make one; should we get an image provider key so it can be generated; what about the logo when the client has none?
- **What already exists:** `docs/BACKGROUND_GENERATION_PLAN.md` (Phase 1 by hand today: no key, no database change; Phase 2 automatic with per-store limits, a monthly ceiling, a master switch and owner approval of every picture; the database side is migration 299 and the function is a parked draft, none applied or deployed) and `docs/LOGO_UPLOAD_PLAN.md` (the client uploads their OWN logo; we never redraw or trace it).
- **Owner's leaning (as stated in chat):** spend a little extra on a client's first build (the generated background is part of it), and charge for later rebuilds. The numbers are the owner's, not recorded here.
- **Open decisions:**
  - **A (assistant's pick):** stay on Phase 1 for the first clients (background made by hand), and offer a code-made text wordmark as the no-logo fallback, replaceable any time. Revisit the generator once the first few clients show the real cost per build.
  - **B:** build the automatic generator sooner. Needs the owner's provider choice and spending cap, current provider docs and prices read first, then the gated steps (apply 299, deploy the function, store the key as a server secret through the secure form, never in chat).
  - **C:** also offer an AI-generated starter logo. Risks: image tools are unreliable at lettering, the result may resemble someone's trademark, and the client may not be able to protect it. Lawyer questions 46 and 47 added.
- **Not started.** Next step is the owner's pick of A, B or C.

## 2. Booking screens: real-account staging test and deploy decision (the last open step of the booking thread)
- Migrations 308 to 311 are applied and read back on staging; the screens are switched on in source only (nothing deployed).
- The owner's test: confirm a request, decline one (it now frees the slot), and check the public page hides a taken time and the form refuses it.
- Then the owner's explicit yes for the site deploy (Netlify builds stay off until then).

## Add more here
(The owner has a longer list; add each item with its question, what exists, and the open decision.)
