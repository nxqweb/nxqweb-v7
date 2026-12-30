# Pre-lawyer brief: which laws touch this product (research run, 2026-12-15)

**Not legal advice, and nothing here has been reviewed by a lawyer.** The owner will hire one. This brief exists to make that lawyer's hours cheaper: it maps each part of the product to the law that usually applies, says what the product already does, and names what to confirm. It builds on `docs/LAWYER_QUESTIONS.md` (47 questions), `docs/LEGAL_AND_DATA_CHECKLIST.md` and `docs/PRIVACY_DATA_INVENTORY.md`; it does not replace them.

How it was made: those repo docs, the code, and web research on 2026-12-15 (links at the bottom). Sources were mostly law-firm alerts and vendor blogs, not statutes, and several disagree with each other. Every date or count below is a **lead to verify**, not a fact to rely on. Public repository rule: no personal details, no prices; where something is unfinished this file names the fix, not the weak spot.

## 1. The five things most likely to matter first (US)
| # | Topic | Why it applies | What to do |
|---|---|---|---|
| 1 | **Creators who get a free site** (`docs/CREATOR_OFFER_ONE_PAGER.md`) | The FTC treats free products, discounts and perks as a "material connection"; a creator who posts about it must disclose it clearly, even if nobody asked them to post. The 2023 Endorsement Guides still apply and 2026 coverage shows enforcement and private lawsuits | Put a disclosure line in the creator agreement and the onboarding sheet (plain "ad" or "sponsored" wording, not only a platform tool); ask the lawyer to review the creator terms |
| 2 | **Subscriptions and cancelling** | Federal "click-to-cancel" was struck down in 2025 and the FTC restarted rulemaking in March 2026; the older ROSCA law still lets the FTC pursue hidden terms and hard cancellation, and many states have their own auto-renewal laws | Before live billing: clear price and renewal wording at signup, a consent step, an easy cancel path in the portal (the Pause and Cancel screens exist), renewal reminders where a state requires them. Lawyer to confirm per state |
| 3 | **The AI receptionist** (`docs/AI_RECEPTIONIST_PLAN.md`) | Recording rules differ by state (roughly a dozen need everyone's consent); some states and the EU require telling people they are talking to an AI. Inbound calls are lighter than outbound; the plan has no outbound calling | Keep the fixed opening line (AI plus recorded or transcribed) that cannot be switched off. Lawyer to read the wording, retention and any state-specific AI notice. Never add outbound AI calling without a separate review |
| 4 | **Privacy laws** | A growing set of US state privacy laws; sources count 20 to 24 depending on what is counted, with more starting 2027 (for example Oklahoma and Louisiana on 1 January 2027). Most have size thresholds a small company may not meet at first, but the thresholds are low in some states | Confirm which thresholds apply and when. Keep the privacy policy, the data request path (`data_subject_requests`) and the "business is the controller of its customers' data" model written down in a data processing agreement template (question 19) |
| 5 | **Reviews and testimonials** | The FTC's rule on fake and manipulated reviews applies to businesses that collect reviews (`/client/reviews`). Filtering who is asked to review so only happy customers are asked is a classic problem | Confirm with the lawyer that the review request flow asks every customer the same way and never hides or buys reviews; keep that sentence in the client help page |

## 2. US federal and state topics, by product area
| Area | What usually applies | What the product has today | To confirm |
|---|---|---|---|
| Marketing email and outreach | CAN-SPAM: honest sender and subject, a postal address, a working unsubscribe honored quickly. Business-to-business is allowed but not exempt | Outreach unsubscribe and compliance helpers exist (`supabase/functions/_shared/outreach-compliance.ts`); outreach is behind the owner's approval | Lawyer to confirm the footer, the address line and suppression handling before the first send |
| Text messages | TCPA needs prior consent for marketing texts | No texting feature is live | Needed only if missed-call text-back (Web Pro, later) is built |
| Kids | COPPA applies if a site is aimed at under-13s or knowingly collects their data | The product collects nothing from children (checklist section 2) | Terms line that the service is for businesses; lawyer to confirm for client sites aimed at kids (question 22) |
| Accessibility | Private lawsuits over inaccessible websites are common in the US; the usual yardstick is WCAG 2.1 or 2.2 level AA | Contrast, labels and keyboard checks exist in tests (`test:a11y`, `scripts/test-form-contrast.mjs`) | Lawyer to say whether we promise a standard in the terms; keep not promising what is not tested |
| Copyright | A US "safe harbor" for hosting user content needs a registered takedown contact and a working process | Takedown design is in `docs/W2_TRUST_AND_SAFETY_DESIGN.md` | Register the contact once a real client hosts content (question 17) |
| Content that must be reported | Providers must report apparent child sexual abuse material | Designed (questions 13 to 15); no automatic law-enforcement reporting by design | Lawyer to confirm the procedure |
| Sales tax and payments | Online sellers face sales-tax duties by state; taking other people's money can make you a regulated "money transmitter" unless a payment provider's connected-account model is used | Stripe is the planned payment provider; the product never holds card numbers (checklist section 2) | Lawyer and tax adviser (questions 26 to 29). Keep every shop payment flowing through the provider's connected accounts, never through NXQX's own bank account |
| Data breach | Every state has a notification law with its own deadline | An incident plan is a lawyer question (42) | Written incident plan before the first client |
| Terms of service | Liability limits, arbitration, auto-renewal disclosure, refund policy, acceptable use | Drafts exist (`src/lib/legalContent.ts`); marked as drafts | Lawyer to write or review (questions 5 to 10) |
| Entity, insurance, trademark | Liability protection, cyber and professional insurance, a name search | Not started | Questions 1 to 4 and 43. **A rename is coming:** run the trademark search on the NEW name before you buy anything with it |
| AI generated pictures and logos | In the US, purely AI-made images generally cannot be copyrighted, and a similar-looking logo can still infringe a trademark | Not built (`docs/BACKGROUND_GENERATION_PLAN.md`) | Questions 46 and 47; tell clients a generated logo is not protected until they register their own trademark |
| Referral rewards | Disclosure and fairness rules for rewards | Program OFF; `docs/REFERRAL_TERMS_DRAFT.md` | Question 30 |

## 3. Membership and the "membership card on a phone" idea (`docs/MEMBERSHIP_PRODUCT_PLAN.md`)
- **Who owns the member list:** the business. NXQX stores it for them, which usually makes NXQX the "processor" and the business the "controller". The business must be able to export its own members and ask us to delete one; the product already has CSV export and an erase path.
- **Recurring charges for memberships** follow the same auto-renewal rules as section 1, item 2, and the shop's own terms. Question 31.
- **Door check-in logs** are location-like data about a person's visits. Keep them short-lived (the design suggests 12 months, to be confirmed) and out of marketing use.
- **Phone wallet passes and tap-to-enter** have platform rules from Apple and Google, not just law. See the membership plan for what is and is not verified.
- **Per-member fees** (charging a business per active member) are a pricing and billing decision. Amounts stay out of this public repository; they are discussed in chat only.

## 4. Taking the product outside the US (later)
Roughly in the owner's stated order (US first, then Spanish-speaking regions). Each row is a question for a lawyer **in that region**.
| Region | What changes | Product pieces it touches |
|---|---|---|
| EU and UK | GDPR / UK GDPR: a lawful reason for each use of data, written agreements with clients (processor terms), rules on moving data out of the region, a local representative once you target people there, cookie consent for analytics and tracking. EU AI Act: telling people they are talking to an AI has applied since 2 August 2026 and was not delayed by the 2026 changes; labelling of AI-made content has its own, sooner deadline. EU accessibility law applies to many online shops. Consumer rules add cancellation rights for online purchases. VAT on digital services | Analytics and heat points (consent-gated today), receptionist opening line, store checkout, data location (one hosting region today), the 24-hour data request path |
| Canada | PIPEDA and Quebec's stricter law; CASL is much stricter than US email law (opt-in) | Outreach, waitlist, newsletter |
| Latin America and Spain | Spanish-language terms must be understandable to the buyer; Brazil's LGPD, Mexico's privacy law, Spain/EU rules | Languages (`docs/W1_LANGUAGES_DESIGN.md`), legal pages in each language (question 33) |
| Australia and others | Own privacy acts, own consumer law | Later |

Practical rule: do not market to a region until its row has been answered. Today the product has no region blocking; a lawyer will say whether one is needed (question 32).

## 5. Order of work for the lawyer (so the first bill is small)
1. **Before the first creator site:** creator agreement and disclosure wording (item 1), Terms and Privacy, the client agreement, the data processing agreement template, entity and insurance basics.
2. **Before live billing:** subscription and cancellation wording, tax registration, the payment-provider terms check, the incident plan.
3. **Before the receptionist goes live:** the opening-line wording, recording consent by state, retention.
4. **Before any non-US client:** section 4 for that region.
Mark each of `docs/LAWYER_QUESTIONS.md` with one of these four buckets at the first meeting.

## 6. What this run did NOT do
It did not read statutes or court opinions directly, did not check every state, and cannot say whether the company is above any size threshold (that needs the owner's real numbers, kept out of this repository). It also cannot judge the wording of the Terms and Privacy drafts the way a lawyer will.

## Sources (read 2026-12-15; verify before relying on any of them)
- State privacy laws: [FPF 2026 report supplement](https://fpf.org/wp-content/uploads/2026/12/FPF-Comprehensive-Privacy-Law-Report-3ed-Supplement.pdf), [Venable mid-year 2026 update](https://www.venable.com/insights/publications/2026/07/2026-mid-year-state-privacy-law-update), [MultiState tracker](https://www.multistate.us/insider/2026/10/28/twenty-four-states-now-have-comprehensive-consumer-privacy-laws)
- Subscriptions: [Gibson Dunn on the restarted negative-option rulemaking](https://gibsondunn.com/ftc-restarts-negative-option-rulemaking-after-eighth-circuit-vacatur-enforcement-under-rosca-continues/), [Jones Day, May 2026](https://www.jonesday.com/en/insights/2026/05/ftc-revives-clicktocancel-rule-new-risks-for-subscription-businesses)
- Creators: [FTC Endorsement Guides Q&A](https://consumer.ftc.gov/business-guidance/resources/ftcs-endorsement-guides-what-people-are-asking), [Morgan Lewis, October 2026](https://www.morganlewis.com/de/pubs/2026/10/scrutiny-over-influencer-marketing-and-endorsements-continues-to-heat-up-in-2026)
- AI voice and recording: [state AI disclosure laws for voice agents](https://www.retellai.com/blog/state-ai-disclosure-laws-voice-agents), [call recording by state](https://getnextphone.com/blog/call-recording-laws-by-state) (vendor blogs: leads only)
- EU AI Act: [Goodwin, August 2026](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force), [Ropes & Gray](https://www.ropesgray.com/en/insights/viewpoints/2026/08/102nfqm/you-talkin-to-me-operationalising-the-eu-ai-acts-transparency-obligations)
