# Website, store and booking on one site

Owner decision 2026-12-25: **One ticket.** One client can have a website, a store and booking in any mix. A visitor sees one site: one address, one menu, one look, and one ticket that
holds the things they buy and the times they ask for, in the order of time. The ticket knows both, so something bought can wait at the appointment instead of being shipped.

## How the parts are stored

- `client_products` (migration 312): one row per part, with its own level and its own on, paused or cancelled.
- `clients.product_family_id`: the main plan. The website builder, the reports and the limits work from it, so a website is always the main plan when a client has one.
- `/owner/client-products`: the owner switches a part on, pauses it or ends it. This never changes the price.

## What draft 66 changes (not applied yet)

| Mix | Before | With draft 66 |
|---|---|---|
| Website, store added | No store area, no setup sheet, pictures refused | Works |
| Store, website added | The website was never built | The website becomes the main plan and is built; the store stays |
| Website or store, booking added | Works | Works |
| All three | Only partly | Works |
| Store paused or ended | The store stayed open | It closes at once, keeps everything, and comes back when it is switched on again |
| Store never bought | Not checked everywhere | Can not be opened |

A store that the client closed stays closed. If the client saves the store settings while the store is off, it also stays closed afterwards, and the client opens it with one press.

Two cases are refused in plain words: a website for an approved client without an approved website form, and a website inside a project that was made from the store template.

## Shop and Book on the client's own address (built 2026-12-25, not live)

A client's website shows their store at `/shop` and their booking page at `/book`. The visitor stays on one address, with the website's own menu, colors, lettering and corners.

- **No second copy.** The website builder writes a `_redirects` file that passes `/shop` and `/book` on to our app, which draws the same store and booking page as always. A fix to the store reaches every client at once.
- **Builder:** `supabase/functions/_shared/site-parts.mjs`. It adds Shop and Book to the menu of the saved pages and to the site map, and writes `site-parts.json` (name, logo, menu, look, the two public page names). When a part is off, everything is taken out again at the next build. A `_redirects` file somebody wrote by hand is never touched.
- **App:** `src/lib/sitePlace.ts` translates the addresses, `src/components/WebsiteAround.tsx` draws the menu, `src/lib/siteLook.ts` reads the look. A shop with a look of its own (such as the glass bubble store) keeps it; only the menu around it follows the website.
- **Kept apart:** only `/shop`, `/book` and the app's script and picture folders are passed on. Portal, owner and sign-in pages do not exist on a client's address, and shoppers never sign in there: "My account" opens on our own address.
- **Search:** on a client's address our own address is never named as the main one (`on-site` in `netlify/edge-functions/public-words.ts`).
- **Paying by card:** the shopper comes back to `/shop` on the website they paid from (owner's yes, 2026-12-25). Only to an address that our own functions saved for this store's client (`project_deployment_configs.production_url`), compared as a whole; any other address leads to the store on our own address, as before. The browser cannot choose. Code: `shopAddress` in `supabase/functions/_shared/store-card/core.ts`.

## The ticket (built 2026-12-25, not live)

On a client's website with both a shop and a booking page the cart is one ticket. A visitor picks a time, presses "Add to my ticket", puts products next to it and gives their details once. "Send request" on the booking page still works by itself.

- **Two halves, nothing new in the database.** Products are the shop's normal cart and order. A time is a normal booking request, sent with the same function as the booking page. Rules: `src/lib/siteTicket.ts`, sending and remembering: `src/lib/useSiteTicket.ts`.
- **Order of steps:** the times are asked for first, then the shopper pays. A time that was just taken is said before any payment. Trying again never asks twice. Appointments stay requests and are never paid online.
- **"Keep it for me at my appointment"** shows only when the shop offers pickup. The order's note then starts with the appointment and its code, and the request names the products, so the business can match the two.
- **Up to three times on one ticket**, because the database takes three requests a day from one person. The browser remembers services and times on that website, never a name or an email.

Needs: a functions deploy, a site publish, the setting `NXQ_CHECKOUT_RETURN_BASE_URL` (already used by card payments), then a rebuild of the client's website. No database change.

Known limits:
- Opening or closing a store or booking page changes the menu only at the next build of the website. Until then a closed page says in plain words that it is not available.
- A website that is not published yet has no address on file, so a test payment from its preview comes back to the store on our own address.
- A shopper who asks for a time and then does not pay has still asked for the time. They can cancel it on the booking page with their code.
- When the business declines an appointment an order was waiting at, nothing happens to the order by itself: the business arranges it with the shopper.
- The order and the appointment are matched by their notes, not linked in the database, and "keep it for me" cannot be chosen while the shop has pickup switched off.
- A moving background of the website is not drawn behind the shop and booking pages; they use its light or dark and its colors.
- Forwarding was tested with a stand-in for Netlify, not on Netlify itself.

## Next steps, in order

1. A price for each part and one bill. A database change of its own, after the owner decides the prices. Today a client has one price, and sending the website form sets it back to the plan's price.
2. A client can ask for a part in the portal.
3. Every page of every part is ready right after sign-up.

Test: `scripts/sql/local-full-schema/regression/344_parts_of_one_site.test.sql`, run by `node scripts/test-local-full-schema.mjs`. Shop, Book and the ticket: `npm run test:site-parts`, `npm run test:site-ticket`, and in a real browser `node scripts/manual/site-parts-e2e.mjs`.
