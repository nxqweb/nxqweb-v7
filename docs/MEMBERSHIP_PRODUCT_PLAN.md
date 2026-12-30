# Membership as a product, linked to the shop (plan, 2026-12-15)

Owner idea (2026-12-15, 2am): a Membership product that links to Commerce. A gym, club or big retailer gives each member a card on their phone; it is checked by a scan today and, later, by a tap on a terminal from the owner's separate hardware venture. Inside the shop, being a member means member prices and the member's info is available to the business. Builds on `docs/W7_MEMBERSHIP_PASS_DESIGN.md` (QR pass and staff check-in, design only) and migration 284 (member list). **Design only: nothing here is built, applied or deployed.** Money amounts stay out of this public file; per-member fee ideas are discussed in chat.

## 1. The idea in four layers (smallest first)
| Layer | What it is | Needs an outside account or hardware? | Honest difficulty |
|---|---|---|---|
| 1. Member list (EXISTS) | `/client/members`: tiers, members, renewal dates, member-only products, CSV export | No | Done, but open to every client until the site deploy; migration 314 is applied on staging (2026-12-16) |
| 2. Phone pass with QR (W7 design) | Member opens a private link, shows a QR and short code; staff scan or type it at the door; every check is logged | No | Medium. New tables, a public pass function, a staff check-in page |
| 3. Link to the shop | The store knows who is a member: member-only products (exists), member prices, "sign in as member" at checkout, order history tied to the member | No (shopper accounts exist, migration 268) | Medium to large. Needs a decision on member prices (section 3) |
| 4. Wallet card and tap | The pass lives in Apple Wallet or Google Wallet; tapping a phone on a terminal verifies it | Yes: Apple and Google developer programs, plus hardware for taps | Large. See section 2 |

## 2. Honest notes on the phone wallet and "tap like AirDrop"
Everything here is from general knowledge and is **unverified**: read Apple's and Google's current wallet pass rules before promising anything, and say so in any sales page.
- **AirDrop is not the mechanism.** AirDrop shares files between nearby Apple devices; it does not verify a membership at a terminal. What phones do for tap-to-verify is the **wallet pass with NFC**: a pass in Apple Wallet or Google Wallet that a reader can read by tap (Google calls its version Smart Tap).
- **A QR or barcode inside a wallet pass is the easy first step** and works on a plain phone camera or a cheap scanner. It needs the Apple and Google pass programs but no special hardware. Apple's tap-capable passes are generally restricted to approved partners and need extra approval; do not plan on them for the first release.
- **The tap terminal** (the "glass spot" for self-checkout) is the owner's separate hardware venture. This product's job is to expose a clean "is this pass valid right now" answer (a small, signed check) that a terminal can call later. Designing that interface early is cheap; building the terminal is out of scope here.
- **Big-chain contracts** (a large wholesale retailer, for example) are enterprise sales with their own security reviews, integration with the chain's existing membership system, and long timelines. They are not a June 2027 goal. Smaller targets that fit the product today: gyms, studios, clubs, co-ops, boutique shops, restaurants with loyalty clubs. A big chain is a "by request" Enterprise conversation, like Web Pro.

## 3. Linking membership to the shop: decisions to make
1. **Member prices:** (A) a percent off per tier, set per store; (B) a second price on each product; (C) member-only products only (what exists). Recommended: **A first** (smallest), B later.
2. **Who is a member at checkout:** (A) the shopper signs in with their shopper account and the store matches their email to the member list; (B) the shopper enters the short code from the pass. Recommended: **A**, with B as the in-person path.
3. **One subscription or two:** Membership and Commerce are separate products (decision G2); a business that wants both holds both. The per-member fee idea is a billing decision, gated behind live Stripe and the spending hold (decision A1), so it cannot start before about July 2027.

## 4. The member's information belongs to the business
- The business is the owner ("controller") of its members' details; NXQX stores and shows them for the business. The business can already export its list as CSV and delete a member.
- What a business may ask a member for (email, address, phone) is the business's choice; the product should only show the fields the business actually collects, and say why at the point of asking. Members must be able to ask the business to correct or delete their record.
- NXQX does not use member details for its own marketing and never shows one business's members to another (the same per-client isolation every other table has; a planted-bug test belongs in the build).
- Legal wording, retention and the data processing agreement are in `docs/LEGAL_PREP_BRIEF_2026-12.md` section 3.

## 5. Build order (each step is local until a gated one)
1. **Gate Membership per client** (migration 314, promoted 2026-12-16, same pattern as Booking). Needed before any real client sees it.
2. **Pass tokens, pass page and staff check-in** per `docs/W7_MEMBERSHIP_PASS_DESIGN.md`, with its planted-bug tests. Needs a migration, then a site deploy.
3. **Shop link, step 1:** member-only price rule (decision 1 above) and the checkout match (decision 2).
4. **Wallet pass file** (QR/barcode inside): needs the owner's Apple and Google developer accounts, so it waits for the spending hold (decision A1).
5. **Validity check for terminals:** a small authenticated "is this pass valid" function that a later terminal can call. Design now, build when the hardware exists.

## 6. What to decide next
- **Option A (recommended):** layers 1 to 3 (gate, QR pass and check-in, shop link) as the first Membership release; wallet and tap stay "coming later" and are not promised on the plans page.
- **Option B:** build only the gate now and park the pass until after the spending hold.
- **Option C:** start with wallet passes first. Not recommended: it needs outside accounts and approvals you do not have yet.
