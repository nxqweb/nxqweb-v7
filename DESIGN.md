# DESIGN.md: how NXQX-Web looks and feels

Every screen, every helper agent and every new component follows this file. It describes the **platform** (portal, owner screens, marketing pages). Client websites and storefronts have their own themes chosen per client; they borrow the principles, not the colors.

## 1. Feeling

Calm, clear, quick (owner decision, 2026-12-23: the whole agency site moves to an Apple-like look). One clear thing to do on each screen, generous space, no clutter, nothing shouting. We take the feel only: never another company's logo, icons, product names, fonts we have no license for, or exact screens.

Three principles (adapted from Apple's Human Interface Guidelines):
- **Clarity:** text is easy to read at every size, icons are obvious, the main action is unmistakable.
- **Deference:** the content (the client's business, their numbers, their customers) is the hero; chrome and decoration step back.
- **Depth:** a gray page, white cards on it, and a frosted bar on top show what sits on what.

## 2. Tokens and files

There are two style sets, and `src/main.tsx` loads only one per page:
- `src/styles/agencyStyles.ts`: the public site, sign-in, the client portal and the owner pages. Edit files in `src/styles/agency/`.
- `src/styles/storeStyles.ts`: client stores (`/store/...`) and booking pages (`/book/...`), with their own themes.

| File in `src/styles/agency/` | Holds |
|---|---|
| `tokens.css` | Every color, corner and shadow, for light and dark |
| `structure.css` | Spacing and grids only; it sits in a cascade layer, so any rule in the files below wins |
| `portal.css` | Sign-in, client portal, owner pages, the top bar and the phone tab bar |
| `public.css` | Home, plans, examples (`px-` classes) |
| `glass.css` | The backdrop and the glass panels, on every page: dark, and the light version for the portal and owner pages |
| `pieces.css` | Small drawn examples, print rules, the packing slip |

| Role | Token |
|---|---|
| Page, card, card inside a card | `--bg` (or `--bg-plain`), `--card`, `--card-2` |
| Main text, second text, hint | `--ink`, `--ink-2`, `--ink-3` |
| Main button, link | `--tint` with `--on-tint`, `--link` |
| Quiet button or track | `--fill`, `--fill-strong` |
| Lines, field edges | `--line`, `--field-line` |
| Good, careful, problem | `--green-*`, `--orange-*`, `--red-*` (`-soft` behind, `-ink` for the words) |
| Corners | `--radius-s` 10, `--radius-m` 14, `--radius-l` 20, `--radius-xl` 28 |

- The main button is white on dark and black on light; gold stays in the small logo. (Blue, `--tint` in `tokens.css`, is only used when the glass is switched off.)
- **Backdrop and glass** (owner request, 2026-12-23): every agency page stands on the silver circuit artwork, with the platinum logo in its middle and clear glass panels with round corners on top. Public pages and sign-in are always dark; the client portal and owner pages start dark and have a light version. The artwork is strong only behind the home page's opening; behind words it is soft. Words never sit straight on the artwork: give a page title, a message or a text row a pane. `agencyLook` in `src/lib/theme.ts` switches every page back to plain cards. Client stores and booking pages keep the client's own look.
- **The light in the wires** runs along the traced wires into the logo (`src/lib/circuitPulse.ts`, drawn by `PremiumBackdrop.tsx`). It rests when the page has scrolled on, the tab is hidden, the device asks for less motion, or the device cannot keep up. A new picture needs new wire coordinates.
- **Logo:** `src/components/BrandLogo.tsx` (owner's final artwork, 2026-12-23): a T between two side plates, together a shield. Main version: white T, gold plates, in every bar and icon. Platinum version: the backdrop. On light pages it sits on a dark tile, because white and pale gold disappear on white. Same shapes in `public/favicon.svg`; `node scripts/manual/make-app-icon.mjs` draws `public/app-icon.png` from that file. The backdrop picks a change up by itself. On the home page the logo stands free under the bar and the opening pane starts below it: nothing covers it.
- Colored icon tiles mark a card or a list row; the color carries no meaning.
- The portal and owner pages are dark until the person picks light (`src/lib/theme.ts`).
- Lettering: the device's own system font on Apple devices, Inter (open license, served from this site) everywhere else. Headings and text share it.
- `node scripts/test-agency-look.mjs` checks the contrast of every token pair, the bar, the page lists and that both style sets stay apart.

## 3. Layout and spacing

- 8-point grid: spacing steps of 4, 8, 12, 16, 24, 32, 48, 64.
- One primary action per screen (the `wide-btn` style); secondary actions are `icon-btn` (gray). A button that opens something carries `aria-expanded` and turns gray by itself.
- Every signed-in page gets `PortalBar`: tabs along the top on a computer, a tab bar at the bottom on a phone, everything else under More. A client gets one tab for each part they really have, with that part's pages in a row underneath (`src/lib/portalTabs.ts`). Helper buttons go into its `#portal-bar-actions` slot and never float over the page.
- Readable line length: about 60 to 80 characters for body text.
- Mobile first. Every screen must work at 360px wide; tap targets at least 44 by 44 px.

## 4. Type

- Sizes from a small scale: caption, body, subhead, title, large title. Do not add one-off sizes.
- Sentence case for headings and buttons ("Add a person", not "Add A Person").
- Numbers that matter (counts, prices, times) are larger than their labels.

## 5. Motion

- Short and purposeful: 150 to 250 ms for small changes, up to 400 ms for panels.
- Motion explains a change (something appears, moves or confirms); it never decorates.
- Always respect `prefers-reduced-motion` (the CSS already does in 25 places; keep it that way).

## 6. Words

- Plain English, short sentences, no jargon ("Waiting for the business", not "Pending approval state").
- Never promise what the product does not do (for example, booking requests are requests until confirmed; nothing is charged or messaged unless it really is).
- Errors say what happened and what to do next, in one or two sentences.

## 7. Accessibility (not optional)

- Every input has a visible label (`htmlFor` and `id`), errors use `role="alert"`, status messages use `role="status"`.
- Color is never the only signal; contrast meets WCAG AA (4.5:1 for body text).
- Everything works with a keyboard; focus is always visible.

## 8. Inspiration library

Pending: the owner will paste text from the public "awesome-design-md" collection. Extracts go in `docs/design/inspiration/` as notes (principles and measurements only, no copied assets), and anything we adopt is written into the sections above.
