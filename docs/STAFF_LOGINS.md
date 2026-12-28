# Staff logins

More than one login for a client's business, each with a role. Built 2026-12-25, the database part is applied (migration 348), switched off.

## How it works

- The **main account** is the login that signed up. It keeps everything it has today.
- A **staff member** has a login of their own and is never treated as the client. All existing rules and functions look for the main account's login, so a staff login gets nothing from them.
- Staff reach the business through one function, `staff_do(action, details)` (draft 76). It checks: is this person on a team and not paused, does the role reach this area, is the action on the fixed list, do the details fit. Only then does it run that one function for the business, and it writes down who changed what.
- Pages that read a table directly (orders, appointments, reports) have an extra read-only rule per area.
- The pages call `supabase.rpc()` as always; `src/lib/staffDoor.ts` sends those calls through the door when a staff member is signed in.

## Roles

| Role | Can do |
|---|---|
| Manager | Orders and payments, products, bookings, leads; sees reports |
| Orders and customers | Orders, customer requests, bookings, leads; sees products |
| Products | Products, photos, stock, categories, show or hide |
| Bookings | Appointments and leads |
| View only | Sees orders, products, bookings, leads and reports |

Always the main account's: billing and plan, the team, deleting anything, refunds by card, settings, the website and its domain, files, opening or closing the store, payment links, the booking page's setup.

## The worker's own portal

Owner's wish (2026-12-27): workers get a portal of their own, not the main one where decisions are made, with some numbers in it.

- It looks different on purpose: the business's own name and first letter in the bar, a "Team" mark and a green line on top (`src/components/StaffPortal.tsx`, `src/styles/staff.css`).
- The start page (`src/components/StaffHome.tsx`) shows today in a few numbers, "Do this next" with the longest waiting things first, appointments of the next 7 days, and the pages of the role. Each role only gets the numbers of its own areas; nothing about money earned, the plan or settings.
- The numbers come from functions and read rules staff already have (`src/lib/staffHome.ts`, `src/lib/staffHomeRead.ts`), so it needs no database change. An area that does not answer is named, the rest still shows.

## People who work at certain locations (draft 90, not applied)

- On the Team page the main account picks "The whole business" or one or more locations for a person. It shows for a business with two or more open locations (the list of the website, `client_locations`).
- Somebody tied to locations sees and changes only the orders, customer requests, appointments and leads of those. They can look at products, not change them, and see no reports. Work without a location stays with the main account and with people who work for the whole business.
- Where new work goes: a rule per kind on the Team page ("Where new work goes"), the location of the booked person, or the location page a website message was sent from (`?place=` in the link, checked by `ingest-business-lead`). Anything can be moved by hand with the location field on each item (`src/components/PlacePick.tsx`).
- The database decides, never the page: `staff_do` refuses an item of another location (hint `staff_other_place`), and lists are filtered inside the functions.
- The Products role cannot be tied to a location, because products are the same everywhere.

## Switch-on order

1. Migration 334 (was draft 59), and best also draft 63, are applied (see `docs/drafts/migrations/README.md`).
2. Migration 348 (was draft 76) is applied. Nothing changes for anybody yet.
3. `staffLoginsOn = true` in `src/lib/staffConfig.ts`, then a site publish.
4. The owner types how many staff logins each plan includes on `/owner/billing`. This is the moment it opens. 0 closes it again for that plan at once.
5. Try it with one real invitation before telling clients.

## Adding something for staff

- When the switch goes on, the help answer "Can my staff have their own login?" changes by itself (`src/lib/assistantFaq.ts`).
- A new page: add it to `staffTabs` in `src/lib/staffAccess.ts`, and its files to `scripts/test-staff-logins.mjs`. Hide what only the main account may do with `isMainLogin()`, and changing buttons with `mayChange(area)`.
- A new function: add it to `client_staff_actions` in a new migration, with its area and level. It must check the business by itself and return a value.
- With draft 90 also set `places` for the new action: `item` (one order, request, appointment or lead: teach it to `nxq_staff_item_here`), `sorted` (the function filters its list with `nxq_work_places()`) or `shared` (the same for every location). Left empty, it is closed to people who work at certain locations.
- Until then all of it is closed to staff.

## Known limits

- Edge functions are closed to staff. So there is no card refund, no opening of files or of pictures in customer requests, and no "talk to add products".
- Until draft 90 is applied, a role counts for the whole business.
- Locations: stock and products are the same everywhere, a shopper cannot pick a location when ordering, and the notes of who did what are only for the main account.
- Removing a person ends their access at once; their empty login stays until they delete it.
- A smaller number of logins on a plan keeps everybody who is in, but nobody new can be added.
- The invitation link is copied and sent by the main account. The system sends no email.
- The activity list keeps 90 days and holds order numbers and product names, never customer details.
