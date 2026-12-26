# Questions for the lawyer review (written 2026-12-10)

**Not legal advice, and nothing here has been checked by a lawyer.** This is a question list to bring to a licensed lawyer (ideally one who handles online platforms or software-as-a-service, and a tax adviser for the money items). Where I state an understanding, it is from memory and unverified; the lawyer's answer wins.
Public repo rule: no personal details, no prices or margins. Keep the owner's own facts (entity, state, bank) for the meeting, not this file.
Related: `LEGAL_AND_DATA_CHECKLIST.md` (what we collect), `W2_TRUST_AND_SAFETY_DESIGN.md`, `W1_LANGUAGES_DESIGN.md`, `REFERRAL_TERMS_DRAFT.md`.

## How to use
1. Bring this list, the product summary in `NORTH_STAR.md`, and the screens a client sees (signup, portal, a sample site).
2. Ask first: "Which of these must be done before the first paying client, and which can wait?" Mark each row below Before first client / Before first non-US client / Later.
3. Write the answers in a private place, not here. Add only a dated one-line "reviewed, changes made to X" back to the repo.

## A. Business setup (before first paying client)
1. Is our entity type right for taking client money and holding client data? Any liability protection we should confirm is in place?
2. What business licences, registrations or sales-tax registrations apply to selling website services in our state?
3. Do we need business insurance (professional liability, cyber)? What would it cover for a site that goes wrong or a data leak?
4. Who is responsible when a client's site harms a visitor (wrong advice, bad product)? How do we limit that in the terms?

## B. Client contract and terms of service
5. Please review or write: terms of service, privacy policy, and a client agreement. We need: monthly billing, cancellation, refunds, what happens to the site and data when a client stops paying or leaves.
6. Who owns the client's content, the site design and the template? Can we reuse generic parts across clients?
7. How should we word "we may hold, remove or end a site"? What notice does a client get, and can we hold first and explain after?
8. What limits on our liability and what guarantees (uptime, results) are safe to state or avoid in marketing?
9. Is it ok to show a client's site as an example or in marketing? What consent wording do we need?
10. Is the way we describe plans on the public pages ("what you get") safe, and what must be reworded so nothing is promised that is not built?

## C. Acceptable use and trust and safety
11. Review the starting list of prohibited categories in the W2 design. What is missing, what is too broad, and what is wrongly named?
12. Our design flags content automatically, then a person decides. Is human-confirmed review enough, and is it ok to hold a site before publishing?
13. My understanding (unverified): US online service providers must report apparent child sexual abuse material to the National Center for Missing and Exploited Children's CyberTipline. Does that apply to us as a website builder and host? What exactly must we do, preserve, and for how long? What should we never do (for example viewing, copying or forwarding the material)?
14. For other crimes (fraud, weapons, threats), what is our duty, and what is optional? Who do we contact for which type, and how do we respond to a subpoena or a law-enforcement request? Please give us a written procedure.
15. We will not build an automatic "send to the authorities" feature. Is that the right call, and what risk do we take on if an automatic flag is wrong about a real person?
16. What are our duties to the owner of a held site: notice, appeal, a refund?
17. Do we need a copyright takedown agent and process for content clients upload (the US notice-and-takedown route)? What do we need to register?
18. How long can we keep flagged content and logs, and what privacy rules limit that?

## D. Privacy, data and the visitors of client sites
19. Are we a data processor for our clients' visitor data (leads, bookings, orders, member lists)? Do we need a data processing agreement template?
20. Which privacy laws apply as we grow (US states, EU/UK, Canada, Brazil, others)? What triggers them: where our client is, where the visitor is, or both?
21. Cookies, analytics and mouse tracking (heat points): what consent wording do clients' sites need per region? Are our current defaults acceptable?
22. Children: what must we do if a client's site is aimed at, or used by, minors? Do we need age rules on any feature?
23. Data location: is it a problem that data is stored in one region while clients and visitors are worldwide?
24. How should a client or visitor request deletion or a copy of their data, and how fast must we respond?
25. Breach: what is our notification duty, to whom and how fast?

## E. Payments and money
26. When clients sell through their shop, are we a payment facilitator, a marketplace, or only a software provider? What must we avoid doing with their money?
27. Please check the payment provider's prohibited-business list and terms against our client types, and tell us what we must pass on to clients.
28. Sales tax and VAT on client sales and on our own fees: who collects, and when must we register, for each region we open?
29. Refunds and chargebacks on client shop orders: who is responsible, and what should the shop terms say?
30. Is our referral and rewards programme (`REFERRAL_TERMS_DRAFT.md`) compliant, including any reporting or disclosure rules?
31. Memberships and recurring charges: what consent, cancellation and reminder rules apply, by region?

## F. Languages and regions (before first non-US client)
32. Which regions can we sell into now, and which need extra steps first? Any export, sanctions or restricted-country rules?
33. Do legal pages (terms, privacy) need to be translated, or is English enough, in each target region? Who is bound by which language version?
34. Any local rules for consumer shops, bookings, and member passes in our first extra regions (the owner's pick: US first, then Spanish-speaking regions)?
35. Accessibility: which standard should sites aim for, and is it a legal duty in any region we target?

## G. Special product families
36. Property listings (real estate): licensing, advertising rules, fair-housing wording, and rules on pulling data from listing providers. Is a link-out model safer than showing listings?
37. Menus and food: any labelling or allergen display duties we should build around?
38. Bookings and receptionist/phone features: call recording, consent, and automated-voice disclosure rules by region.
39. AI-written content and summaries: do we need to disclose AI use to clients or visitors, and who is responsible for AI mistakes?
40. Phone passes (QR check-in): any rules on storing member data on a phone wallet, and on door-access data?

## H. Support and records
41. How long must we keep invoices, contracts and logs, and when must we delete?
42. Do we need a written incident plan, and what would a lawyer want in it?
43. Do we need a trademark search or registration for the NXQX-Web name and logo?
44. Anything else a lawyer would check before we sell to the first paying client that we did not think to ask?

45. How long may a business keep a record of past appointment times (with no names attached) after the visit, and does that change if the request it came from was erased? (`docs/W4_BOOKING_GATED_CHANGES_DESIGN.md`, G4)

46. If we generate a picture for a client's website background (or a starter logo when the client has none) with an outside image service, who owns it, who is liable if it resembles someone else's work or trademark, and what must our terms say about it? (`docs/BACKGROUND_GENERATION_PLAN.md`, `docs/LOGO_UPLOAD_PLAN.md`)
47. Is a plain text wordmark (the business name set in a licensed font, in the client's colors) safe to offer as a default logo, and what should we tell the client about protecting it as a trademark?

## Meeting tip
Mark each question: **Before first client / Before first non-US client / Later**. A lawyer will price the work by scope, so asking the first-client set first keeps the first review small.
