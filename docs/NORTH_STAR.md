# NXQX-Web north star (public version, written 2026-12-04)

This repository is public. This page says where the product is going and how decisions are made, in plain words. It has no prices, no money detail, no personal details and no description of unfixed weaknesses; the owner keeps the private version.
Status and numbers live in `docs/NXQ_RUNTIME_HANDOFF.md` (see "Canonical launch checklist"). This page does not repeat them.

## The goal
NXQX runs a business's whole digital life as one connected system: the website first, then the tools around it (leads, bookings, an online shop, a phone-answering assistant, reports), all under one login and one portal.
The business owner should not have to manage servers, plugins or five different dashboards. They tell NXQX what the business does; the system builds, checks and keeps the site up to date; the owner stays in control of anything that matters.

## Who it is for
**Owner decision, 2026-12-24 (Pacific): Terium is for businesses of every size, up to very large ones someday, not only small or local ones.** Public wording says so. It never claims a size, customer or capacity the product cannot back up; bigger companies go through Enterprise, agreed by hand. The first launch steps below stay the same.

Businesses and creators anywhere in the world: trades, cleaning, salons, cafes, shops, studios, coaches, bands and similar. They need a real site that looks like theirs, brings in enquiries and stays maintained, without hiring an agency. The launch focus is local businesses and creators in the United States; more languages and regions follow in the order set in `docs/MASTER_PLAN.md` (owner decision D1, 2026-12-09: worldwide, local first).

## What it must feel like
- **A real site, not a template stamp.** The client's own name, services, logo and look. Honest copy: it never invents licences, awards, years in business, prices or guarantees.
- **Simple.** One clear next step on every screen. Plain words, no jargon.
- **Safe by default.** Nothing goes live, is billed or is sent to the public without the owner's explicit approval.
- **Honest about what exists.** The public pages promise only what is built and proven. If a feature is not live, the wording says so.

## Principles (decisions already made)
1. **Website first, then add-ons.** Launch the managed website product, then add business tools as optional packs. Nothing is added to the launch just because it is possible.
2. **The owner decides; the system executes.** One approve or deny per client starts an automatic, repeatable build. Retries reuse what was already created. A deny creates nothing.
3. **Preview is not production.** Production changes are exact, fast-forward-only and locked until verified. Local checks never publish anything.
4. **Each client's data stays theirs.** Tenant data is only read through authenticated, per-client boundaries; the browser never holds service credentials.
5. **Proof before promise.** A feature is called done only with evidence: a test, a break-it control run, or a real run on staging. Local simulations are not launch evidence.
6. **Nothing risky by accident.** Workflows, migrations, deployments, secrets, billing and anything that touches an outside service need the owner's explicit approval in chat. Parked work (patches and drafts) waits in the repository until then.
7. **Every month counts.** Build credits and provider budgets are limited; builds are off by default and used on purpose.

## What the product is made of
- **Business websites** (the launch product): signup, owner approval, automatic build, client preview, owner-gated publish, a client portal for requests, files, leads and reports. Tiers differ in what they include; the plans page is the source of truth.
- **Commerce**: online shops managed by their owners inside plan limits; kept supported while the Business side evolves.
- **Later, in order of readiness:** richer reports, more page types, an AI phone assistant, extra business tools. Each is written up as a plan in `docs/` and is not part of the first launch.

## An idea for later: scroll-story sites (not planned for the first launch)
Owner idea, 2026-12-06: some clients will want a premium site where the page tells a story as the visitor scrolls, with objects that move, and later richer 3D scenes. Direction, not a commitment:
- Built per client from what the client uploads about their own business (real pictures, real services, real words), never from invented claims. Realistic and premium, not gimmicky.
- A separate, higher tier of the product, not part of the standard templates. The standard sites stay fast, simple and accessible.
- Must stay safe for every visitor: a calm fallback for people who ask their device for less motion, keyboard and screen-reader access, a fast first load on a phone, and no heavy 3D on devices that cannot take it.
- The client chooses a story style from drawn examples, like the logo spot choice, and the owner reviews the result before it is published.
- Pricing and scope are the owner's decision and are kept out of this public file.
It becomes a real plan (its own document with tests and a proof build) only when the owner decides to start it.

## What "ready to launch" means
Defined by the canonical launch checklist in `docs/NXQ_RUNTIME_HANDOFF.md`, kept in three separate parts so they are never blended into one number: code that is built and tested, database changes applied to staging, and live verification with the real outside services. The owner gives the final sign-off.

## How work is done here
- Small, reversible steps on a safe branch; every push passes the same checks CI runs.
- Every important rule has a test, and every test has a break-it control run that proves it can fail.
- Unclear product questions come to the owner as clearly labelled options, not guesses.
- Each session ends with an up-to-date handoff so the next one resumes without re-deriving anything.

## Not decided yet (owner decisions)
Which clients get new templates, how reviews are collected for the website, which provider and key priorities come first, and the production scheduling approach. Each is tracked as an option list in the handoff file.
