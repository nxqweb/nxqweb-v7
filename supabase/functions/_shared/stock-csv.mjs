// Stock CSV import checker (design: docs/W3_STOCK_AND_SPOTS_DESIGN.md section 3 rule 6, 2026-12-10). NOT wired into any function or page yet. Pure: no network, no database.
// One bad row rejects the WHOLE file (nothing is half imported); the answer lists the first problems with their line numbers so the client can fix the file and try again.
// Header, in this order: sku, location, public_label, private_label, quantity, low_threshold. A spot needs at least one of the two labels; low_threshold may be blank (means 0).

export const HEADER = Object.freeze(["sku", "location", "public_label", "private_label", "quantity", "low_threshold"]);
export const LIMITS = Object.freeze({ bytes: 1_000_000, rows: 5000, errors: 50, sku: 80, location: 120, publicLabel: 80, privateLabel: 120, quantity: 1_000_000 });

// A leading = + - @ can turn a cell into a formula when someone opens the file in a spreadsheet; refuse those, and anything that looks like markup.
const FORMULA = /^[=+\-@\t\r]/;
const MARKUP = /[<>]/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏⁠﻿]/;

// A small CSV reader: quotes, doubled quotes, commas and line breaks inside quotes, CRLF or LF, a leading byte-order mark. Returns rows of cells, or { error } for an unbalanced quote.
function readCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false, i = 0, line = 1, rowLine = 1;
  const pushRow = () => { row.push(cell); rows.push({ line: rowLine, cells: row }); row = []; cell = ""; };
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  for (; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
      else { if (ch === "\n") line += 1; cell += ch; }
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      pushRow(); line += 1; rowLine = line;
    } else cell += ch;
  }
  if (quoted) return { error: "A quoted value is never closed." };
  if (cell !== "" || row.length) pushRow();
  return { rows };
}

// checkStockCsv(text) -> { ok: true, rows: [{ sku, location, publicLabel, privateLabel, quantity, lowThreshold }] } or { ok: false, errors: [{ line, field, message }] }
export function checkStockCsv(input) {
  const text = typeof input === "string" ? input : "";
  const fail = (line, field, message) => ({ ok: false, errors: [{ line, field, message }] });
  if (!text.trim()) return fail(1, "file", "The file is empty.");
  if (new TextEncoder().encode(text).length > LIMITS.bytes) return fail(1, "file", "The file is too big. Split it into smaller files.");
  const parsed = readCsv(text);
  if (parsed.error) return fail(1, "file", parsed.error);
  const all = parsed.rows.filter((r) => !(r.cells.length === 1 && r.cells[0].trim() === ""));
  const head = (all[0]?.cells ?? []).map((c) => c.trim().toLowerCase());
  if (head.join() !== HEADER.join()) return fail(all[0]?.line ?? 1, "header", `The first line must be exactly: ${HEADER.join(",")}`);
  const body = all.slice(1);
  if (!body.length) return fail(1, "file", "There are no stock rows under the header.");
  if (body.length > LIMITS.rows) return fail(1, "file", `Too many rows (the limit is ${LIMITS.rows}). Split the file.`);

  const errors = [], rows = [], seen = new Set();
  const bad = (line, field, message) => { if (errors.length < LIMITS.errors) errors.push({ line, field, message }); };
  for (const { line, cells } of body) {
    if (cells.length !== HEADER.length) { bad(line, "row", `Expected ${HEADER.length} values, found ${cells.length}.`); continue; }
    const [sku, location, publicLabel, privateLabel, quantityText, lowText] = cells.map((c) => c.trim());
    const text_ = (field, value, max, required) => {
      if (!value) { if (required) bad(line, field, "This is required."); return !required; }
      if (value.length > max) { bad(line, field, `Too long (the limit is ${max}).`); return false; }
      if (FORMULA.test(value) || MARKUP.test(value) || CONTROL.test(value)) { bad(line, field, "This cannot start with = + - @ or contain < > or hidden characters."); return false; }
      return true;
    };
    const okSku = text_("sku", sku, LIMITS.sku, true);
    const okLoc = text_("location", location, LIMITS.location, true);
    const okPub = text_("public_label", publicLabel, LIMITS.publicLabel, false);
    const okPriv = text_("private_label", privateLabel, LIMITS.privateLabel, false);
    if (okPub && okPriv && !publicLabel && !privateLabel) bad(line, "public_label", "Give a public label, a private label, or both.");
    const whole = (field, value, blankIs) => {
      if (value === "" && blankIs !== undefined) return blankIs;
      if (!/^\d{1,7}$/.test(value)) { bad(line, field, "This must be a whole number, zero or more."); return null; }
      const n = Number(value);
      if (n > LIMITS.quantity) { bad(line, field, `Too large (the limit is ${LIMITS.quantity}).`); return null; }
      return n;
    };
    const quantity = whole("quantity", quantityText);
    const lowThreshold = whole("low_threshold", lowText, 0);
    const key = `${sku.toLowerCase()}\u0000${location.toLowerCase()}`;
    if (okSku && okLoc) { if (seen.has(key)) bad(line, "sku", "This product and location appear twice in the file."); seen.add(key); }
    if (okSku && okLoc && okPub && okPriv && quantity !== null && lowThreshold !== null && (publicLabel || privateLabel)) rows.push({ sku, location, publicLabel, privateLabel, quantity, lowThreshold });
  }
  return errors.length ? { ok: false, errors } : { ok: true, rows };
}
