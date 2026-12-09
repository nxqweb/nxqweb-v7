# W1 design: regions and languages (written 2026-12-09, design; owner choices: D3 Option A, up to three languages per site, first list of eleven)

Nothing here is deployed. Built and tested, NOT wired in: `supabase/functions/_shared/site-languages.mjs` (language list, normalizing, the browser-language suggestion, language paths, hreflang tags, `lang` and `dir`).

## 1. What a client gets
- One site in up to three languages. The first is the default; the other two live under their own folder (`/es/...`), so each can be found through search.
- A visible language switcher on every page. A first-time visitor is only SUGGESTED a language from their browser setting (never redirected, never decided by server or location); their pick is remembered in the browser.
- Right-to-left layout for Arabic (`dir="rtl"`), proper `lang` on every page, `hreflang` tags and a sitemap entry per language.
- Region is a separate setting from language (a Spain site and a Mexico site both use Spanish): wording choices, currency display, contact format, time zone and the legal pages (privacy, terms) per region.

## 2. Who writes the words
The client writes their own content per language in the setup form. The platform's fixed template words (buttons, headings, "Get in touch") come from a translation table kept in the repo, one file per language. Machine drafts are allowed only as drafts: a native reader checks each language before it is offered to clients. Never claim a language is supported until it has been checked.

## 3. Pieces, in build order
1. Template: language folders, `lang`/`dir`, hreflang, switcher (a tested template change; needs the builder to copy per-language pages).
2. Setup form: choose up to three languages and a region; a content box per language.
3. Planner and builder: carry the languages into the plan and write the per-language pages (gated function deploy).
4. Sitemap and SEO per language.
5. The portal itself in other languages (last, largest).
6. Region packs: legal pages, currency and format, payment availability check.

## 4. Real constraints (verify each from its source before relying on it)
Payment and payout availability per country, tax and invoice rules, privacy law per country, translation quality, and support in the client's time zone and language.

## 5. Not decided
Which regions open first (D7); which languages are checked by a native reader first; whether translation help uses the AI key later.
