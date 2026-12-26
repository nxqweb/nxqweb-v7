# Scenario atlas and roadmap: every journey, what to add, in what order (written overnight 2026-12-16)

Start here for "what are we missing?". It walks every person and every situation the product will meet, says what exists today, what could go wrong, and what to add. It does not repeat the other plans; it points to them (`docs/MASTER_PLAN.md`, `docs/BUILD_MAP_2026-12.md`, `docs/NORTH_STAR.md`, `docs/PATH_TO_LAUNCH.md`). Nothing here is applied, deployed or decided. Every real fork is labelled **OWNER DECISION** with options. Written for a public repository: no prices or margins, no detail about unfixed weaknesses (those go to the owner in chat).

**Labels used in the tables**
- **Local** = code, tests and docs only; safe to build any time.
- **Migration** = needs a database change (a draft, then the guarded staging steps).
- **Account** = needs an outside account or key (voice, payments, email, AI); waits for the spending hold (about July 2027).
- **Lawyer** = needs the lawyer's read first (`docs/LAWYER_QUESTIONS.md`, `docs/LEGAL_PREP_BRIEF_2026-12.md`).
- **Built** = exists in source today. **Live** = on the staging site today.

---

## 1. Who uses this (and what each one wants in one sentence)

| Person | Wants | Where they are today |
|---|---|---|
| **A. The owner (you)** | See what needs me today, change nothing by accident, never be surprised | Owner portal: 20+ pages, an exception center, launch readiness, products per client (new) |
| **B. A business client** (barber, bakery, plumber) | "My site is up, customers can reach me, I do not have to think about it" | Client portal: a flat grid of about 19 cards plus Commerce cards, journey, files, billing |
| **C. The client's staff** (a barber on shift) | One screen for my day, no training | Nothing yet; the Today page (`/client/today`, Built) is the first piece |
| **D. A visitor / customer** | Find the business, book or buy in under a minute on a phone | Public store, booking page, request form |
| **E. A shopper with an account / a member** | See my orders, show my pass, renew | Shopper account (Built); membership list (Live), pass and scan (planned) |
| **F. A creator or partner** | A clear offer, a link, a payout I can trust | Kits and one-pagers (docs); no payout system |
| **G. The lawyer / an accountant / a support helper** | Read-only, scoped access and exports | Not built |

---

## 2. The journeys, scenario by scenario

### J1. Finding us and signing up (visitor to new client)
| Scenario | Today | What could go wrong | Add |
|---|---|---|---|
| Someone lands from a creator's video on a phone | Public home, plans, examples (Live) | Slow first load; plan names that sound alike (fixed for Enterprise vs Web Pro) | A one-screen "which plan is for me" quiz that ends on one plan; a speed budget check on the home page (a CI check exists for the bundle) — **Local** |
| They want to see a real example | Examples page (Built) | Examples look the same as each other | Three examples by trade (barber, bakery, plumber) with a "use this look" button — **Local** |
| They sign up | Sign-up and email check (Built) | Confirmation email lands in spam or never comes; they give up | A "did not get the email" help line with resend and a plain explanation; a check on which email address they typed — **Local**; branded email sending — **Account** |
| They sign up in another language | Language switcher (some screens) | Half the screens in English | A per-screen translation coverage list so the owner knows what is not translated — **Local** |
| They sign up with a wrong business name or a copied one | Free text | Trademark or lookalike problems | An owner review step before a name goes on a public site — **Local** + **Lawyer** |
| They abandon half way | Nothing | Lost lead | Save progress and one reminder email — **Local** to save, **Account** to email |

### J2. Setting a client up (the owner's side, first 10 minutes to launch)
| Scenario | Today | What could go wrong | Add |
|---|---|---|---|
| Intake form filled out | Client flow v2 (Built, see `docs/CLIENT_FLOW_V2_PLAN.md`) | A field is missing and the build stalls silently | "Missing before we can build" list shown to the client in plain words — **Local** |
| Client uploads a logo and photos | Upload cards (Live) | Huge files, wrong types, copyright | Size and type guidance in the card; owner review flag — **Local** |
| Client has no logo | Open question (`docs/DETOUR_LIST_2026-12.md`) | They wait for us | **OWNER DECISION** (see section 7, decision 3) |
| Preview ready | Preview requests, redesign card (Live) | Client approves then changes mind; two people approve | One approver per project, shown on the preview; change requests counted — **Local** |
| Launch day | Launch journey and readiness (Built) | Domain not connected; email not set up | A launch checklist the client sees, with who owns each step — **Local** |
| The owner sets up a client by hand | Owner screens + products per client (Live) | Forgetting to add Booking or Membership for a paying client | A "what does this client have" one-page summary on the owner side that lists products, plan, last login, open items — **Local** |

### J3. A client's everyday life
| Scenario | Today | What could go wrong | Add |
|---|---|---|---|
| Opens the portal in the morning | Flat grid of cards | They do not know what needs them | **A "Needs you" inbox on the portal home**: new leads, booking requests, low stock, expiring items, failed payment, change requests; one list, newest first, each row one tap — **Local** (reads data that already exists) |
| Wants to find "where do I change my hours" | Look through cards | Gives up and emails us | **A search box on the portal** over pages, help terms and common actions ("change my hours", "add a product", "download my list") — **Local** (partly built tonight, see section 8) |
| Does the same thing weekly | Manual | Forgets | Saved shortcuts (pin 4 cards to the top) — **Local** |
| Makes a mistake (deletes a product, declines a request) | Some confirm prompts | Cannot undo | A 30-day "recently removed" for products and requests with Restore — **Local** for the screen, **Migration** for soft delete |
| Two people share the login | Not supported | Shared passwords | Staff logins with limited rights (see J4, J12) — **Migration** |
| Wants a monthly summary | Monthly report (Starter keeps it, wording fixed) | Never opened | A one-paragraph "your month" on the portal home; email copy later — **Local** / **Account** |
| Is away on holiday | Nothing | Site keeps taking requests | A "closed until" switch that shows a friendly banner and pauses booking — **Migration** (small) |

### J4. Booking, in depth (customer, business, staff)
**Built and Live:** request form, free times, confirm, cancel, decline, no-double-booking, per-service buffers, weekly hours, time zones. **Built, not applied:** people at the same time (draft migration 315, with the owner card and the Today page).

| Scenario | Today | What could go wrong | Add |
|---|---|---|---|
| Customer wants to cancel or move their appointment | Request code only; they must contact the business | Customers phone, owner has to find it | A "manage my booking" page opened by the request code: cancel or ask to move, which creates a request for the owner — **Migration** (a public function) |
| Customer does not show up | Nothing | Repeat no-shows | A "no show" mark and a count per customer (owner only); optional deposit later — **Migration**, **Account** for deposits |
| Business closed for a holiday or a day off | Weekly hours only (date-limited rules exist in the data) | Customers book a closed day | A "closed days" list on the booking screen — **Local** UI + **Migration** only if the existing date rules are not enough (check first) |
| One barber is out sick | The number "people at the same time" must be lowered by hand | Overbooking | Staff on shift (J4b below) |
| Walk-ins | Not modelled | Online times look free but the chair is busy | A one-tap "block this hour" on the Today page — **Local** + **Migration** (uses a confirmed block) |
| Daylight saving change | Time zone aware | Off-by-an-hour requests the week of the change | A test pass with fake dates around the change in the local database test — **Local** |
| Customer in another time zone | Times shown in the business zone | They misread it | Show "(business time)" plus the customer's local time on the form — **Local** |
| Two services in one visit (cut + colour) | One service per request | Customer books twice | Bundled services — later, **OWNER DECISION** |
| Group class with several seats | Refused for now | Fitness or workshop clients cannot use it | Seats per service (the column exists) — **Migration**; plan with the membership work |
| Reminders | None (no messages are sent) | No-shows | Email or text reminders — **Account**; a copy-paste "reminder text" button now — **Local** |
| Waitlist for a full time | None | Lost business | "Tell me if this opens" request — **Migration**, **Account** to notify |

**J4b. Several people on shift (owner idea 2026-12-16).** Ladder, each step usable on its own:
1. *People at the same time* — a number per business (Built, draft 315).
2. *Staff list* — names, each with their own hours; the customer can pick a person or "anyone". Database already has staff profiles. **Migration** + screens.
3. *Clock in and out* sets the number automatically (a "who is in today" panel on the Today page, tap to clock in). Staff login with a PIN. **Migration**; time records may need **Lawyer**.
4. *Supplies list* ("running low on gel"): a plain checklist, not stock tracking — **Local** + **Migration**.

### J5. Selling things (Commerce)
| Scenario | Today | What could go wrong | Add |
|---|---|---|---|
| Customer orders, owner packs and ships | Orders, usage, readiness (Built) | Customer asks "where is my order" | An order status page by code with the shipping step and a message box — **Migration** (public read by code), **Local** UI |
| Refund or return | Owner marks manually | Money moves outside the system | A return request flow and refund log (no money moves here until payments are live) — **Local** + **Migration**; refunds themselves — **Account** |
| Out of stock | Stock per location (Built) | Customer buys what is gone | "Only 2 left" and "notify me" — **Local** / **Migration** |
| Abandoned cart | None | Lost sales | A reminder email — **Account** |
| Sales tax, shipping zones, currencies | Shipping fees (Built); tax and currencies planned | Wrong tax is a legal problem | Keep "no tax calculation" explicit on screens until the lawyer and a tax tool are chosen — **Lawyer** |
| Restricted or illegal goods | Trust and safety workstream (W2) | A shop sells something not allowed | A product category block list and report-a-listing link — **Local** + **Lawyer** |
| Photos missing | Product images (Built) | Ugly store | "Add a photo" nudges on the needs-you inbox — **Local** |

### J6. Membership (Costco / gym style)
Plan in `docs/MEMBERSHIP_PRODUCT_PLAN.md`; the product gate is Live (migration 314).
| Scenario | Add |
|---|---|
| Member joins on the store | A join button on the store linked to a tier (member list exists; join flow is the gap) — **Migration** |
| Member shows a pass at the door | A QR pass page for the member and a scan page for the business (design in `docs/W7_MEMBERSHIP_PASS_DESIGN.md`) — **Migration** |
| Phone scan has no signal | Offline list of valid passes cached for the day — **Local** (careful design) |
| Membership renews, lapses, is paused, is cancelled | States and dates exist; no automatic renewal (needs payments) — **Account** |
| Family or shared membership | Several people under one membership — **OWNER DECISION** later |
| Business closes the program | Export the member list and end it cleanly — **Local** |
| Member asks "delete my data" | A per-business delete or export request — **Migration**, **Lawyer** (member data belongs to the business) |

### J7. The AI receptionist (waits for the voice account and the AI key)
| Scenario | What to design now (all **Local** until accounts exist) |
|---|---|
| Call outside opening hours | A script for after-hours: take a message, book a request, give hours |
| Emergency words ("fire", "chest pain") | Always hand off or give the local emergency instruction; never try to solve it |
| Spam, robocalls, abusive callers | Hang-up rules and a daily cap on minutes per client |
| Caller wants a booking | The call picks a FREE time and fills the booking request form (request only, never a confirmation) |
| Caller speaks another language | Language detect and reply; fall back to "please text us" |
| Caller does not want to be recorded | Consent line and a no-recording path (**Lawyer**: recording laws vary by state and country) |
| Receptionist is wrong or makes something up | It answers only from what the business wrote down and the site content; low confidence means "I will pass this on" |
| Minutes run out mid-month | A warning at 80 percent and a clear rule at 100 percent; the client sees the counter on the portal |

### J8. Plans, billing and leaving
| Scenario | Today | Add |
|---|---|---|
| Upgrade or downgrade | Owner plan-change screen (Built) | A client-facing "change my plan" request with a preview of what changes and what is lost — **Local** |
| A second product (Booking on top of a website) | Add-on rows per client (decision G2, Live) | Show every product the client has on the billing page with one line each — **Local** |
| Payment fails | Billing lifecycle (Built, owner side) | A 3-step reminder ladder, a grace period, then a pause (never a surprise delete) — **Local** screens; **Account** for sending |
| Client wants to cancel | Cancel flow (owner side) | Export first ("here is your data"), then cancel, then a take-down checklist — **Local** + **Lawyer** |
| Client wants their site elsewhere | Not supported | An "export my site" bundle (files, content, domain steps) — **Local**; decision whether to offer it — **OWNER DECISION** |
| Invoice, receipt, tax details | Billing status page (Built) | Downloadable receipts — **Account** (payments) |

### J9. When something breaks (for everyone)
| Scenario | Today | Add |
|---|---|---|
| A page crashes | "Report a problem" button (Live) | Include the page, the time and the last action automatically (no personal data) — **Local** |
| Our provider is down (database, host, payments, email, AI) | Provider health screen (Built) | A public status line and a calm banner: "Booking is paused for a few minutes" — **Local** |
| A client cannot log in | Forgot and reset (Built) | A "locked out" help path that does not leak whether an email exists — **Local** |
| A client's site goes down | Website health (Built) | Plain-words explanation plus "what we are doing" — **Local** |
| A bug corrupts data | Backups doc, free plan has none | Take a nightly export of the critical tables to a private place before launch — **Account** (storage) |
| A cost spike (AI, SMS, storage) | Usage counters, cost reservations | Hard daily caps per client and per day for the whole platform, with an owner alert — **Local** (rules) + **Account** |

### J10. Data, privacy and law (all **Lawyer**; US first)
Covered in `docs/LEGAL_PREP_BRIEF_2026-12.md`. Scenario list to take to the lawyer, not to implement ahead of the lawyer: data export and delete per person and per business; retention of booking requests (owner idea: clear after a set number of days with an emailed list first); recording and AI-voice consent; click-to-cancel rules; reviews and endorsements; children's data; breach notice; terms for the member data a business holds.

### J11. The owner's own day
| Scenario | Today | Add |
|---|---|---|
| "What needs me?" | Exception center, launch readiness | **One owner home**: top five things, each with a button (approve, read, ignore), yesterday vs today counts, cost so far this month — **Local** |
| Something looks wrong with one client | Client lifecycle, products per client | A "view as this client" read-only mode — **Migration** (careful: access control), **Lawyer** |
| A client reports abuse by another | Trust and safety plan | A report queue with templates — **Local** |
| Rename the company again | One-command rename (Built and rehearsed) | Run the trademark search first (owner task) |
| Run all the gated steps safely | Guarded staging workflow with the Approve click | Keep as is; add the "form card" to the handoff — already a standing rule |

### J12. Worldwide and languages
Languages: switcher exists on part of the app; translations are not complete. Currencies, time zones, date and phone formats, right-to-left languages, and per-country rules (tax, privacy) are the expansion list. Add now (**Local**): a translation coverage report, a currency and date formatting helper used everywhere, a test that fails if a new screen has hard-coded English strings without an entry. Add later (**Lawyer** / **Account**): per-country terms and a tax tool.

### J13. Growth: creators, referrals, founding clients
Kits exist (`docs/CREATOR_*`, `docs/FOUNDING_CLIENT_PROGRAM_PLAN.md`). Gaps: a creator link that remembers who sent a signup (referral attribution), a creator dashboard (signups and status, no money until payments are live), clear disclosure wording for free products (see the legal brief). **Local** for the link and the dashboard; payouts — **Account** + **Lawyer**.

---

## 3. "As easy as Google": how to make everything findable and calm

Six rules, each with the concrete thing to build.

1. **One front door.** Every signed-in person lands on a home that answers "what do I do next?" in one list (the needs-you inbox for clients, the owner home for you). Cards are for "I want to go somewhere"; the inbox is for "tell me".
2. **Search before menus.** One search box in the header of every signed-in page. It finds pages ("billing"), actions ("change my hours", "add a product"), help terms and, for owners, clients by name. Typing three letters shows results; Enter opens the first one. The ranking logic is built tonight (`src/lib/portalSearch.ts`, 10 offline checks); the visible "Find anything" box and a first "Needs you" list are built too (`src/components/PortalFindBar.tsx`, mounted at the top of the portal home; source only until the next site deploy).
3. **Group, do not pile up.** Replace the flat grid of about 19 cards with the proposed tabs from the master plan (W8): Website, Shop, Bookings, Members, Assistant, Reports, Settings, shown only for what the client has. Keep search as the shortcut.
4. **Same pattern everywhere.** A page has a title, one main button, a back link, plain empty states ("Nothing booked yet. Share your link."), plain errors (what happened, what to do), and an undo or a confirm for anything that closes or deletes something.
5. **Plain words and few words.** One reading level, no internal terms ("workspace", "capability", "entitlement") on client screens; a test that scans client pages for a banned-words list — **Local**.
6. **Phone first, keyboard friendly, fast.** Every client page is checked at a phone width; every button reachable by keyboard; a budget for page weight (CI already checks the main bundle); no spinner longer than two seconds without a message.

Other small things that add up: a "recently visited" row; a "what changed since last time" line after each deploy ("Today page added"); a first-run tour of three steps per product (Booking: set up, open my page, answer a request); inline help links to a short page or a 60-second video; a consistent "Contact us" that opens a form with the page and the client already filled in.

---

## 4. What is missing, ranked

**P0: before any real client pays (all small; most are Local)**
1. Needs-you inbox on the portal home. 2. Search box (started). 3. "Manage my booking" cancel and move by request code. 4. Closed days. 5. A real "report a problem" with the page filled in. 6. Export my data (per client) and cancel-with-export. 7. Nightly export of critical tables (**Account**). 8. Provider-down banner. 9. Hard cost caps and alerts. 10. Terms and privacy text read by the lawyer (**Lawyer**).

**P1: first month**
Staff list and pick-a-person; clock-in ladder step 3; reminder messages (**Account**); order status by code; return requests; QR pass and scan; client-facing plan change request; owner home; referral attribution; translation coverage.

**P2: later**
Waitlist; seats and group classes; bundled services; view-as-client; family memberships; per-country tax and terms; export-my-site; native app only if clients ask.

---

## 5. Order of work I would take (so each step uses what the last one built)

1. Finish and ship what is already built (migration 315, the site deploy) — gated, needs the owner.
2. Local builds with no gate, in this order: portal search (started) → needs-you inbox (reads existing data) → closed days UI check → "report a problem" context → banned-words test → translation coverage report.
3. Drafts that need a migration, one at a time, each proven the same way (sidecar test, planted-bug control, preflight): manage-my-booking, soft delete / recently removed, closed-until switch, staff list, supplies list, order status by code.
4. Account-dependent work only after the spending hold: reminders, email, payments, voice, AI.

---

## 6. Risks I would watch (so nothing surprises us)

- **Too many cards:** past about 25 cards a flat grid stops working; do the tabs before adding more pages.
- **Replacing live functions:** draft 315 replaces four live booking functions; every such change gets a read-only dry run and a log read.
- **Per-business data and the lawyer:** member lists and booking requests hold other people's details; retention and deletion rules come from the lawyer before automation.
- **Cost:** AI, voice and SMS are the only costs that grow with clients' customers; caps first, features second.
- **One person (the owner) is the approver for everything gated:** keep every gated step short, with a form card, a link and a log read, as now.
- **Naming:** the company name will change again; keep using the one-command rename and run the trademark search before buying anything with the new name.

---

## 7. OWNER DECISIONS this plan raises (answer A, B or C; none is urgent)

1. **Portal layout.** A: tabs (Website, Shop, Bookings, Members, Assistant, Reports, Settings) plus search (my pick). B: keep the grid and only add search and the needs-you inbox. C: leave as is for launch.
2. **Customers cancelling or moving a booking.** A: a "manage my booking" page opened with the request code that creates a request for the business (my pick). B: only a "call us" line. C: later.
3. **Logos and backgrounds for clients without them** (`docs/DETOUR_LIST_2026-12.md`). A: hand-made plus a text wordmark (my pick). B: auto-generator. C: AI-made (needs the AI key).
4. **Staff on shift.** A: people-at-the-same-time number only for launch (my pick). B: also the staff list and pick-a-person. C: B plus clock-in.
5. **Retention of booking requests.** A: a "download my list, then clear older than N days" button, N chosen by the business, with the lawyer's default (my pick). B: automatic monthly clear with an emailed list (needs email). C: keep everything until the client deletes it.
6. **Export my site** when a client leaves. A: yes, as part of cancel (my pick, trust builder). B: only data, not the site. C: no.
7. **Spending hold.** Keep "no outside accounts until about July 2027" as is, or pull one account forward (the one that unlocks the most: email, because reminders, receipts, sign-up help and password mail all need it).

---

## 8. What was built or fixed overnight (2026-12-16)
- Bug fixes with tests: the Today page no longer lists already-confirmed requests as waiting; the owner "Products per client" screen ignores stale answers and asks before pausing or cancelling.
- Portal search logic (`src/lib/portalSearch.ts`, 10 offline checks) and the search box (`src/components/PortalFindBar.tsx`) with a "Needs you" list (`src/lib/needsYou.ts`, 12 offline checks); mounted at the top of the portal home, source only until the next site deploy. The Needs you list shows four signals today (new appointment requests, orders waiting for payment, new leads, new customer requests); low stock and failed payment each need a small read function and stay on the list above.
- Everything pushed on the safe branch; nothing applied to staging or deployed.
