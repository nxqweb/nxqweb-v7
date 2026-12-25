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

## Next steps, in order

1. A price for each part and one bill. A database change of its own, after the owner decides the prices. Today a client has one price, and sending the website form sets it back to the plan's price.
2. A client can ask for a part in the portal.
3. Shop and Book pages on the client's own address, in the client's own look, with one menu.
4. The ticket: products and appointments together, one checkout. Appointments stay requests that the business confirms, as today.
5. Every page of every part is ready right after sign-up.

Test: `docs/drafts/migrations/66_parts_of_one_site.test.sql`, run by `node scripts/test-local-full-schema.mjs`.
