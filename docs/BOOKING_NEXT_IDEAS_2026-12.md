# Booking: next ideas from the owner (2026-12-16, after the staging test passed)

Status: IDEAS ONLY. Nothing here is built, promoted or decided. Each needs the owner's pick first, and anything that stores people's data needs the lawyer read (`docs/LAWYER_QUESTIONS.md`, question 45 covers appointment retention).

## 1. More than one person per time slot (several barbers on shift)
Today the booking page treats a business as one chair: one confirmed appointment blocks the time for everyone.
- Option A (recommended first step): one setting per business, "how many people can be booked at the same time". The owner sets it once. BUILT AS DRAFT 28 and PROMOTED to migration 315 on 2026-12-16 (local proof only, not applied; see `docs/BOOKING_PARALLEL_SLOTS_DESIGN.md`).
- Option B: real staff, each with their own hours; a customer picks a person or "anyone".
- Option C: leave it as one chair for now.
- Owner's follow-on idea: staff clock in and out (phone, or a screen in the back) and that count sets how many people can be booked right now. This sits on top of A or B. Open questions: how staff clock in without a shared password, and whether time records need the lawyer.

## 2. Clear old requests with a report
The owner wants requests removed after a set time, with a list of the appointments and decisions sent to the client first.
- Option A (recommended first step): a "download my list, then clear requests older than N days" button on the booking screen. No email needed.
- Option B: the same, automatic every month, with the list emailed. Needs the email provider account, which waits for the spending hold.
- Retention length and what the report holds go to the lawyer (question 45).

## 3. A phone or desk view for the shop
STEP ONE BUILT 2026-12-16 (source only, not deployed): `/client/today`, a phone-friendly read-only page with today's confirmed appointments (next one marked), the requests still waiting, tap-to-call links for plain phone numbers, and an automatic refresh every minute. It uses only functions that already exist, and the booking screen has a "Today" button. Still to do: the install-from-the-browser (web app) wrapper and the arrival nudge (needs the email provider).
The portal works, but an owner should not open it every morning. First step: a "today's requests" screen that works on a phone and can be installed from the browser (no app store). Later: a push or email nudge when a request arrives (needs the email provider). A native app only if clients ask for it.

## 4. A supplies list ("we are running low on gel")
A small shared list inside the portal: item, who asked, status (needed, ordered, done). It does NOT replace stock tracking in Commerce; it is a plain checklist for things a shop needs.

## 5. AI receptionist and booking
A call should be able to pick a FREE time and fill in the booking request form for the caller. It stays request-only (never a confirmation), as in `docs/AI_RECEPTIONIST_PLAN.md`. Waits for the voice account and AI key.
