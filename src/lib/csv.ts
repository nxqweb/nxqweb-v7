// A spreadsheet-safe CSV file. Every cell is quoted; a cell that starts with = + - @ (or a tab/return) gets a leading apostrophe so Excel or Sheets
// never runs it as a formula (a customer could have typed anything as their name). Opens correctly in Excel thanks to the byte-order mark.
const csvCell = (value: string) => { const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value; return `"${safe.replace(/"/g, '""')}"`; };
export const csvFile = (rows: readonly (readonly (string | number)[])[]): string => `\uFEFF${rows.map((row) => row.map((cell) => csvCell(String(cell))).join(",")).join("\r\n")}\r\n`;

export function downloadFile(name: string, content: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
