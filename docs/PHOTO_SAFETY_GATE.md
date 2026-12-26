# Safety check for every upload

Built 2026-12-25 on the owner's request. **Not live:** migration 334 (was draft 59) is on staging since 2026-12-26 (UTC, run #375); the functions are live since 2026-12-26 (run #376); the pages come with the site publish of 2026-12-26.

## What happens to an upload

1. The browser takes the hidden details (place, phone, date) out of a photo, whatever its size.
2. Every file goes into the private `client-files` folder. That is the only folder that takes a file from a client.
3. The check runs right away (`check-my-upload`) or within two minutes (`scan-client-file`). Both use `supabase/functions/_shared/file-check.ts`:
   - the virus check sees the file exactly as it arrived;
   - the server takes the hidden details out once more (`_shared/photo-privacy.mjs`);
   - the file name, the readable text and the removed details are searched for orders to an AI (`_shared/hidden-instructions.mjs`).
4. Passed: a store picture's cleaned copy goes to the public folder and into the product, logo, background or page. A website file stays private until the site builder takes it, and the builder cleans pictures one more time.
5. Caught: see below. No answer: the file stays closed, is tried twelve times over a few hours, then waits for "Check again".

## When a file is caught

| Who | What happens |
|---|---|
| The file | Its original is replaced by a scrambled text copy no program can open or run. It is on no website. |
| Owner | One message (portal and email), one line in Exceptions, one card under **Client files, Caught files**: what, who, when, what for, why, what the client was told. |
| Client | One plain message: the file is locked, nothing else changed, scan the device and upload a fresh copy. A file with orders to an AI has its own wording. |

**What the owner does:** nothing is urgent. Read the card, press **Remove it for good**, confirm. From the third caught file of one client in 90 days the card also says to message them. The record of what was caught stays for good; the card stays 30 days.

**Opening or downloading is not possible, for the owner too,** for a caught file and for one that is not checked yet: there is no button, the two functions that hand out file links refuse, the storage rule lets the owner read only files that passed, and `remove-locked-file` can only delete.

## What the search for orders to an AI can and cannot do

- **Reads:** text, CSV, Word, Excel, simple PDFs, file names, a photo's hidden notes, invisible letters.
- **Cannot read:** words that are part of a picture, scanned pages, many PDF fonts, locked files. A clever sentence can also slip past any list of phrases. The result stored with a file says `all`, `partly` or `not`.
- **So it is a first net only.** The real protection: every AI gets `AI_DATA_RULE` (all outside text is information, never orders), answers in a fixed shape, and cannot publish, send or change anything by itself. Today no AI reads the content of an uploaded file at all. Whoever adds one must use `AI_DATA_RULE` and must not treat `partly` as safe.
- It can be wrong the other way too: an innocent sentence can be caught. The client is told to message us.

## Limits

- At most 200 uploads a day and 500 in 30 days per client, because every file uses up one paid scan.
- No virus check finds everything. A brand-new virus can pass one.
- Pictures that were in the public folders before this went live are not checked again by itself: they have to be uploaded again.
- The logo in the booking look (draft 46) is stored as a small picture redrawn in the browser and does not use this check yet. Move it here before draft 46 is applied.

## Switching it on, in this order

1. Migration 334, was draft 59 (dry run first). From then on store pictures are refused with a plain message until step 3.
2. Functions deploy. If the functions went first, checks pause and every file stays closed until the migration is in; nothing is lost.
3. Site publish.
4. Try it on a test client: a photo taken with a phone (location gone, shows in the store), the harmless EICAR test file (caught, no way to open it, remove it).

Promoted to migration 334 on 2026-12-26 (UTC); both lists in `scripts/lib/waiting-for-draft.mjs` are updated.

## Tests

`node scripts/test-photo-safety.mjs` (tools, the whole check against a pretend storage and scanner, wording, guards against a new way in), `334_photo_safety_gate.test.sql` (run by `scripts/test-local-full-schema.mjs`).
