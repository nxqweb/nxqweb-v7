# W2 design: trust and safety (written 2026-12-09, design only; owner choices: hold every build before publish, D4 Option A)

Not legal advice; a lawyer shapes the policy and the reporting procedure before any client outside the launch group. Nothing here is applied or deployed. Public repo: this describes intent, not weak points.

## 1. Principles
1. A machine may FLAG; only a person decides. Nothing is deleted, banned or reported to anyone automatically.
2. Hold before publish: a build that is flagged is not published until the owner reviews it. A clean build proceeds as today.
3. False alarms are expected (a "bath bomb" candle shop, a "shooting" photographer). The scan never calls a client a criminal; it only says "please look at this".
4. Keep records of what was flagged, who decided, when and why.

## 2. What is checked
Text the client supplies or the plan produces: business name and description, services, product names and descriptions, links, link labels, wording. Later: uploaded images (needs a provider and a key) and the site's published pages after each change.
Categories (a starting list for the lawyer to edit): illegal drugs for sale; weapons or explosives for sale or build instructions; counterfeit or stolen goods; fraud, phishing, or fake identity documents; child safety concerns; hate or violence promotion; adult content; unlicensed regulated goods (for example prescription medicine); malware and credential collection.

## 3. Flow
1. Build runs, the plan and pages are produced.
2. `scanContent` (`supabase/functions/_shared/content-safety.mjs`, built and tested, NOT wired in) returns `pass` or `hold` with findings (category, field, short excerpt).
3. `hold`: the site is not published; the owner sees a review item. Owner actions: approve (false alarm, recorded), ask the client to change it (message sent), or end the site (a recorded decision).
4. After publish, every change runs the same scan. A public "report this site" link feeds the same queue.
5. An AI check (when a key exists) adds a second opinion on borderline text; it can only add findings, never remove a rule-based hold.

## 4. Reporting to authorities
No automatic reports. The owner follows a written procedure made with a lawyer: what to preserve, who to contact for which kind of material, and how to respond to legal requests. My understanding (unverified, a lawyer must confirm) is that US providers must report apparent child sexual abuse material to the National Center for Missing and Exploited Children; other crimes and other countries differ.

## 5. Data (sketch for a later parked migration; nothing applied)
`content_review_items(id, client_id, build_id, status, findings jsonb, created_at, decided_by, decided_at, decision, note)`, owner-only read and write, RLS on, no client access to other clients' items. Retention follows `docs/PRIVACY_DATA_INVENTORY.md` once updated.

## 6. Open items
Lawyer: policy text, procedure, retention. Owner: wording shown to a client whose site is held. Provider: current prohibited-business list for payments (read it). Staffing: a held build waits for a human, so the owner needs a response habit.
