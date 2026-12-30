# W7 design: membership passes and check-in (written 2026-12-10, design only; builds on migration 284, nothing changed)

## 1. What exists
Migration 284 and the page `/client/members`: tiers (name, perks), members (email, name, phone, status active, paused or ended, renewal date, notes), member-only products, CSV export. It is a LIST. It does not charge anyone, send email, issue a pass or check anyone in (the page says so).

## 2. Goal
A gym or club gives each member a pass on their phone (a QR code and a short number) that staff can check at the door, so the business has a real membership card without building an app.

## 3. Design v1 (no email provider, no wallet accounts, no hardware)
1. **Pass token.** Each member gets a random, unguessable token (at least 128 bits) and a short human code (8 characters, no look-alike letters). The token is NOT the member id and carries no personal data. The business can rotate (replace) a token at any time, for example after a lost phone; the old one stops working at once.
2. **The pass page.** A member opens `/pass/<token>`: it shows the business name, the tier, the member's first name, a QR code of the token, the short code and the valid-until date. The page is `noindex`, has no cookies or trackers, and shows "not valid" with no detail for a wrong, rotated or ended token (it never says which). It works as a bookmark or home-screen shortcut on a phone.
3. **How the member gets the link:** v1 has no email sending (needs the email provider and keys). The business copies each member's pass link from the portal, or prints a QR card, and sends it themselves. Emailing it automatically is a later step.
4. **Check-in.** Staff sign in to the business portal and open a check-in page: scan the QR with the phone camera or type the short code. The answer is one of: valid (shows tier and name), expired or paused (shows the reason and renewal date), not found. Each check-in is logged (when, which staff login, result); a second scan within a few minutes is shown as "just checked in" instead of a new entry.
5. **Validity rules** come from the existing columns: active and not past `renews_on` means valid; paused and ended mean not valid. No new billing logic; renewal dates are still entered by the business.
6. **Privacy.** The log holds member id, time, staff and result only. Retention is a decision for `docs/PRIVACY_DATA_INVENTORY.md` (suggest 12 months). A member can ask the business to delete their record and log (the existing erase path in the portal).

## 4. Later (each needs a decision and often an outside account)
Phone wallet passes (Apple and Google each have their own developer accounts and rules; unverified, read them before promising); automatic email of the pass and renewal reminders (email provider and keys); taking payment for renewals (Stripe live); tap-to-enter doors (needs hardware and a per-site integration, out of scope).

## 5. Tests to write first
Wrong, rotated and ended tokens all give the same plain "not valid"; the pass page leaks no email, phone or notes; a client cannot read another client's check-in log; a staff check-in of another business's token says not found; paused and expired members are refused with the right reason; two quick scans make one log entry; token strength and uniqueness; the page is noindex. Planted-bug control for each.

## 6. Gated
New tables (token, check-in log), a public pass function and a staff check-in function: a migration and a portal plus site deploy. A decision on log retention is needed first.
