// Customer reviews on the business website (finding F5, owner decision 2026-12-04): ONLY reviews the client typed in themselves, never invented, never fetched.
// Path: the client's setup brief ("Customer reviews (optional)", one review per line) -> prepare-build-plan (plan.reviews) -> build-business-website (site.config.js "reviews")
// -> the template's reviews section (hidden when there are none). Pure functions, no network. The label must match src/lib/websiteBrief.ts.

export const REVIEWS_LABEL = "Customer reviews (optional)";
export const MAX_REVIEWS = 6;
export const MAX_QUOTE = 400;
export const MAX_NAME = 60;
export const MAX_DETAIL = 80;
export const REVIEWS_TITLE = "What customers say";

// The signed setup report is "Label: value" lines, and any line with a colon starts a new field. A review that contains a colon would be cut in two,
// so the form swaps each colon for a look-alike character and the parser swaps it back.
export const COLON_STAND_IN = "∶";

const DASHES = /\s[-–—]\s/g; // " - ", " – ", " — " (a dash with a space each side, so hyphenated words stay whole)
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const UNSAFE = /[<>]|(?:https?:\/\/|www\.|javascript:|data:|mailto:|tel:)/i;

function clean(value, limit) {
  return String(value ?? "").replace(CONTROL, "").replace(/\s+/g, " ").trim().slice(0, limit);
}

// Used by the client form: one review per line, at most six lines, colons made safe. Returns text for the report.
export function reviewsReportText(raw) {
  return String(raw ?? "")
    .split("\n")
    .map((line) => clean(line, MAX_QUOTE + MAX_NAME + MAX_DETAIL + 10).replaceAll(":", COLON_STAND_IN))
    .filter(Boolean)
    .slice(0, MAX_REVIEWS)
    .join("\n");
}

// "Quote" - Name, detail   (the quote may be wrapped in quote marks; the split is at the LAST spaced dash so dashes inside the quote are fine)
export function parseReviews(text) {
  const items = [];
  for (const rawLine of String(text ?? "").split("\n")) {
    const line = clean(rawLine.replace(/^\s*-\s+/, "").replaceAll(COLON_STAND_IN, ":"), 1000);
    if (!line) continue;
    const matches = [...line.matchAll(DASHES)];
    const cut = matches.at(-1);
    if (!cut || cut.index === undefined) continue; // no attribution: skipped, we never guess who said it
    const quote = clean(line.slice(0, cut.index).replace(/^["“”']+|["“”']+$/g, ""), MAX_QUOTE);
    const [name, ...rest] = line.slice(cut.index + cut[0].length).split(",");
    const item = { quote, name: clean(name, MAX_NAME), detail: clean(rest.join(","), MAX_DETAIL) };
    if (item.quote && item.name) items.push(item);
    if (items.length >= MAX_REVIEWS) break;
  }
  return normalizeReviews(items);
}

// Anything stored in a build plan is untrusted until it is normalized here.
export function normalizeReviews(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const quote = clean(entry.quote, MAX_QUOTE);
    const name = clean(entry.name, MAX_NAME);
    const detail = clean(entry.detail, MAX_DETAIL);
    if (!quote || !name || UNSAFE.test(`${quote} ${name} ${detail}`)) continue;
    out.push(detail ? { quote, name, detail } : { quote, name });
    if (out.length >= MAX_REVIEWS) break;
  }
  return out;
}

// What the builder spreads into site.config.js: nothing at all when there are no reviews (the template then keeps the section hidden).
export function reviewsConfigExtra(value) {
  const items = normalizeReviews(value);
  return items.length ? { reviews: { title: REVIEWS_TITLE, items } } : {};
}
