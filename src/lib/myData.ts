// "Download my data": the client's own copy, put together in their own browser. Pure rules and words only; src/lib/myDataReader.ts reads the rows.
// The readable page holds words typed by strangers (inquiries, orders, notes), so every value is escaped and the page allows no scripts, pictures or outside addresses.

export type DataRow = Record<string, unknown>;
export type DataPart = { title: string; about: string; rows: DataRow[]; more?: boolean };
export type DataCopy = { business: string; madeAt: string; parts: DataPart[]; missing: string[] };

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// "contact_email" -> "Contact email"
export const fieldLabel = (key: string) => { const words = key.replaceAll("_", " ").trim(); return words.charAt(0).toUpperCase() + words.slice(1); };

export function fieldText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join("\n");
  if (typeof value === "object") return Object.entries(value as DataRow).flatMap(([key, item]) => (fieldText(item) ? [`${fieldLabel(key)}: ${fieldText(item)}`] : [])).join("\n");
  const text = String(value);
  const time = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? Date.parse(text) : Number.NaN;
  return Number.isNaN(time) ? text : new Date(time).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
}

// Parts with nothing in them are left out; a part that could not be read is named, so nobody thinks it was empty.
export function filledParts(copy: DataCopy): DataPart[] { return copy.parts.filter((part) => part.rows.length > 0); }

export function dataPage(copy: DataCopy, company: string): string {
  const parts = filledParts(copy);
  const row = (item: DataRow) => {
    const fields = Object.entries(item).flatMap(([key, value]) => { const text = fieldText(value); return text ? [`<div><dt>${escapeHtml(fieldLabel(key))}</dt><dd>${escapeHtml(text)}</dd></div>`] : []; });
    return fields.length ? `<li><dl>${fields.join("")}</dl></li>` : "";
  };
  const section = (part: DataPart, index: number) => `<section id="part-${index}"><h2>${escapeHtml(part.title)} <small>${part.rows.length.toLocaleString("en-US")}</small></h2><p>${escapeHtml(part.about)}</p>${part.more ? "<p><strong>Only the newest ones fit in this file. Write to us for the rest.</strong></p>" : ""}<ul>${part.rows.map(row).join("")}</ul></section>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(copy.business)}: your data</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:52rem;margin:0 auto;padding:1.5rem;color:#1d1d1f;background:#fff}h1{font-size:1.7rem}h2{margin-top:2.2rem;border-top:1px solid #d2d2d7;padding-top:1.2rem}h2 small{color:#6e6e73;font-weight:400}ul{list-style:none;padding:0}li{border:1px solid #d2d2d7;border-radius:12px;padding:.7rem 1rem;margin:.6rem 0;break-inside:avoid}dl{margin:0}dl div{display:flex;flex-wrap:wrap;gap:.2rem 1rem;padding:.15rem 0}dt{color:#6e6e73;min-width:10rem}dd{margin:0;flex:1 1 16rem;white-space:pre-wrap;overflow-wrap:anywhere}nav a{display:inline-block;margin:.2rem .8rem .2rem 0}</style></head>
<body><h1>${escapeHtml(copy.business)}: your data</h1><p>Everything ${escapeHtml(company)} keeps for your business, made on ${escapeHtml(fieldText(copy.madeAt))}. This file may hold details of your customers, so keep it somewhere safe.</p>
<p>The files and photos you uploaded are listed here by name. You can open and save each one under Files in your portal.</p>
${copy.missing.length ? `<p><strong>These parts could not be read this time: ${escapeHtml(copy.missing.join(", "))}. Try again later, or write to us.</strong></p>` : ""}
<nav>${parts.map((part, index) => `<a href="#part-${index}">${escapeHtml(part.title)}</a>`).join("")}</nav>
${parts.map(section).join("\n")}
</body></html>
`;
}

export const dataFile = (copy: DataCopy): string => JSON.stringify({ business: copy.business, made_at: copy.madeAt, not_read: copy.missing, ...Object.fromEntries(filledParts(copy).map((part) => [part.title.toLowerCase().replace(/[^a-z]+/g, "_"), part.rows])) }, null, 2);

export function copyLine(copy: DataCopy): string {
  const parts = filledParts(copy);
  const total = parts.reduce((sum, part) => sum + part.rows.length, 0);
  return `Your copy is ready: ${total.toLocaleString("en-US")} ${total === 1 ? "record" : "records"} in ${parts.length} ${parts.length === 1 ? "part" : "parts"}.`;
}
