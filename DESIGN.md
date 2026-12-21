# DESIGN.md: how NXQX-Web looks and feels

Every screen, every helper agent and every new component follows this file. It describes the **platform** (portal, owner screens, marketing pages). Client websites and storefronts have their own themes chosen per client; they borrow the principles, not the colors.

## 1. Feeling

Premium, calm, quick. Think "Apple-level clarity" in a dark graphite and gold room: one clear thing to do on each screen, generous space, no clutter, nothing shouting. Inspiration may come from the big design systems (Apple first), but we never copy another company's logo, icons, product names or exact screens.

Three principles (adapted from Apple's Human Interface Guidelines):
- **Clarity:** text is easy to read at every size, icons are obvious, the main action is unmistakable.
- **Deference:** the content (the client's business, their numbers, their customers) is the hero; chrome and decoration step back.
- **Depth:** layers (glass panels, soft shadows, gentle motion) show where you are and what sits on top of what.

## 2. Tokens we already have (use these, do not invent new ones)

From `src/styles/nxq.css` and `src/styles/nxqx-neural-glass.css`:

| Role | Token | Notes |
|---|---|---|
| Base background | `--nxq-graphite` | Near-black graphite |
| Main text | `--nxq-text` | Light on dark; theme-switched values exist |
| Secondary text | `--nxq-muted`, `--nxq-soft` | For hints and captions only |
| Accent | `--nxq-gold`, `--lux-gold`, `--nxq-champagne` | Sparingly: one accent per area, never for body text |
| Highlights | `--nxq-platinum`, `--nxq-diamond` | Fine lines and focus states |
| Glass panels | `--nxq-glass-bg`, `--nxq-glass-bg-strong`, `--nxq-glass-border`, `--nxq-panel` | Panels sit on the background as layers |
| Card corners | `--nxq-card-radius` (28px) | Smaller controls use proportionally smaller radii |

Headings use the serif already in the CSS (`--px-serif`, Cormorant Garamond with Georgia fallback); body and controls use the system sans stack.

## 3. Layout and spacing

- 8-point grid: spacing steps of 4, 8, 12, 16, 24, 32, 48, 64.
- One primary action per screen (the `wide-btn` style); secondary actions are `icon-btn`.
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
