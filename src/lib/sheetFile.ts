// Reads a spreadsheet (.xlsx, .csv, .tsv or .txt) in the visitor's own browser and gives back its rows as plain text. The file itself is never sent or stored anywhere, and nothing
// in it can run: formulas are ignored (only the value Excel saved is read), macros, links and pictures are never opened. No library; pure functions that also run in Node for the tests.
export const maxSheetBytes = 15_000_000;
export const maxSheetRows = 10_000;
const maxColumns = 200;
const maxUnpacked = 120_000_000; // a small file can unpack to gigabytes on purpose: stop there

export type SheetRows = { rows: string[][]; lines: number[]; more: boolean }; // lines: the row number each row has in the person's own spreadsheet; more: there were rows past the limit
export class SheetProblem extends Error {}

type Line = { n: number; cells: string[] };
function tidy(found: Line[], more: boolean): SheetRows { // no empty lines, no empty cells at the end
  const kept = found.map(({ n, cells }) => ({ n, cells: cells.slice(0, maxColumns).map((cell) => cell.trim()) })).filter(({ cells }) => cells.some(Boolean));
  const width = kept.reduce((most, { cells }) => cells.reduce((last, cell, i) => (cell && i + 1 > last ? i + 1 : last), most), 0);
  return { rows: kept.map(({ cells }) => Array.from({ length: width }, (_, i) => cells[i] ?? "")), lines: kept.map(({ n }) => n), more };
}

// ---------- CSV: quotes, line breaks inside quotes, and whichever separator the program that wrote it used
export function readCsv(text: string): SheetRows {
  const whole = text.replace(/^\ufeff/, "");
  const source = whole.replace(/^sep=.\r?\n/i, "");
  const head = source.slice(0, 5000).replace(/"(?:[^"]|"")*"/g, "").split(/\r?\n|\r/)[0];
  const separator = [",", ";", "\t", "|"].map((mark) => ({ mark, n: head.split(mark).length })).sort((a, b) => b.n - a.n)[0].mark;
  const rows: Line[] = [];
  let line = source === whole ? 1 : 2;
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let more = false;
  for (let i = 0; i < source.length; i += 1) {
    const letter = source[i];
    if (quoted) {
      if (letter !== "\"") cell += letter;
      else if (source[i + 1] === "\"") { cell += "\""; i += 1; }
      else quoted = false;
    } else if (letter === "\"" && cell.trim() === "") { cell = ""; quoted = true; }
    else if (letter === separator) { row.push(cell); cell = ""; }
    else if (letter === "\n" || letter === "\r") {
      if (letter === "\r" && source[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((value) => value.trim())) rows.push({ n: line, cells: row });
      row = [];
      line += 1;
      if (rows.length > maxSheetRows) { more = source.slice(i + 1).trim() !== ""; break; }
    } else cell += letter;
  }
  if (cell || row.length) { row.push(cell); rows.push({ n: line, cells: row }); }
  return tidy(rows.slice(0, maxSheetRows + 1), more);
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); } // older Excel files
}

// ---------- Excel: a zip file full of XML
async function unzip(bytes: Uint8Array): Promise<(name: string) => Promise<string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const broken = () => new SheetProblem("This Excel file looks damaged. Open it in Excel or Google Sheets, save it again, and try once more.");
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 66_000 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw broken();
  const entries = new Map<string, { at: number; packed: number; method: number }>();
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0 && at + 46 <= bytes.length && view.getUint32(at, true) === 0x02014b50; i -= 1) {
    const nameLength = view.getUint16(at + 28, true);
    entries.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)), { at: view.getUint32(at + 42, true), packed: view.getUint32(at + 20, true), method: view.getUint16(at + 10, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let left = maxUnpacked;
  return async (name) => {
    const entry = entries.get(name);
    if (!entry) return "";
    if (entry.at + 30 > bytes.length) throw broken();
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
    const packed = new Uint8Array(bytes.subarray(start, start + entry.packed));
    if (entry.method === 0) return new TextDecoder().decode(packed);
    if (entry.method !== 8) throw broken();
    if (typeof DecompressionStream === "undefined") throw new SheetProblem("This browser cannot open Excel files. Save the list as a CSV file and pick that one.");
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const next = await reader.read().catch(() => { throw broken(); });
      if (next.done) return text + decoder.decode();
      left -= next.value.length;
      if (left < 0) { await reader.cancel().catch(() => undefined); throw new SheetProblem("This file is too big to open here. Split it into smaller files."); }
      text += decoder.decode(next.value, { stream: true });
    }
  };
}

const marks: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const point = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "");
const plain = (xml: string) => xml.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => point(parseInt(hex, 16))).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex?: string, number?: string, word?: string) => (word ? marks[word.toLowerCase()] : point(hex ? parseInt(hex, 16) : Number(number))));
const texts = (xml: string) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((match) => plain(match[1])).join("");
const attribute = (tag: string, name: string) => plain(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");
const columnOf = (ref: string) => { let n = 0; for (const letter of /^[A-Z]{1,3}/.exec(ref)?.[0] ?? "") n = n * 26 + letter.charCodeAt(0) - 64; return n - 1; };

export async function readXlsx(bytes: Uint8Array): Promise<SheetRows> {
  const open = await unzip(bytes);
  const xml = async (name: string) => (await open(name)).replace(/<(\/?)[a-zA-Z0-9]+:(?=[a-zA-Z])/g, "<$1"); // some programs write <x:row> for <row>
  const book = await xml("xl/workbook.xml");
  if (!book) throw new SheetProblem("This is not an Excel list. Save it as .xlsx or CSV and try again.");
  const links = new Map([...(await xml("xl/_rels/workbook.xml.rels")).matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target")]));
  const shared = [...(await xml("xl/sharedStrings.xml")).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((match) => texts(match[1] ?? ""));
  const visible = [...book.matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => !/\sstate="(?:hidden|veryHidden)"/.test(tag));
  for (const sheet of visible) { // the first sheet with a list in it
    const target = links.get(attribute(sheet, "r:id") || attribute(sheet, "id")) ?? "";
    const page = await xml(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
    const rows: Line[] = [];
    let more = false;
    let n = 0;
    for (const [, about, line] of page.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      n = Number(attribute(about, "r")) || n + 1;
      if (!line) continue;
      const row: string[] = [];
      let next = 0;
      for (const [whole, head, inside = ""] of line.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        if (!whole) continue;
        const ref = attribute(head, "r");
        const column = ref ? columnOf(ref) : next;
        next = column + 1;
        if (column < 0 || column >= maxColumns) continue;
        const kind = attribute(head, "t");
        const value = /<v(?:\s[^>]*)?>([^<]*)<\/v>/.exec(inside)?.[1] ?? "";
        row[column] = kind === "s" ? shared[Number(value)] ?? "" : kind === "inlineStr" ? texts(inside) : kind === "e" ? "" : kind === "b" ? (value === "1" ? "TRUE" : "FALSE")
          : kind === "str" ? plain(value) : value === "" ? "" : Number.isFinite(Number(value)) ? String(Number(Number(value).toPrecision(15))) : plain(value);
      }
      const filled = Array.from(row, (cell) => cell ?? "");
      if (!filled.some((cell) => cell.trim())) continue;
      if (rows.length > maxSheetRows) { more = true; break; }
      rows.push({ n, cells: filled });
    }
    if (rows.length > 1) return tidy(rows, more);
  }
  return { rows: [], lines: [], more: false };
}

export async function readSheet(name: string, bytes: Uint8Array): Promise<SheetRows> {
  if (bytes.length > maxSheetBytes) throw new SheetProblem("This file is too big. Please keep it under 15 MB, or split it into two files.");
  if (bytes.length === 0) throw new SheetProblem("This file is empty.");
  const starts = (...head: number[]) => head.every((byte, i) => bytes[i] === byte);
  let found: SheetRows;
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new SheetProblem("This is an older or locked Excel file. Open it, choose Save as, pick .xlsx (without a password) or CSV, and try that file.");
  if (starts(0x50, 0x4b)) {
    if (/\.numbers$/i.test(name)) throw new SheetProblem("Numbers files cannot be read here. In Numbers choose File, Export to, Excel or CSV, and pick that file.");
    found = await readXlsx(bytes);
  } else {
    const wide = starts(0xff, 0xfe) || starts(0xfe, 0xff);
    if (!wide && bytes.subarray(0, 4000).includes(0)) throw new SheetProblem("This is not a list we can read. Please pick an Excel (.xlsx) or CSV file.");
    found = readCsv(decode(bytes));
  }
  if (found.rows.length < 2) throw new SheetProblem("We found no list in this file. The first line needs the column names, and every product goes on its own line below.");
  return found;
}
