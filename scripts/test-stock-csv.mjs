// Offline test for supabase/functions/_shared/stock-csv.mjs (2026-12-10). SCSV_ROOT lets the control run test a broken throwaway copy.
import path from "node:path";
import { pathToFileURL } from "node:url";
let failures = 0;
function check(name, ok) { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } }
const root = path.resolve(process.env.SCSV_ROOT || ".");
const { checkStockCsv, HEADER, LIMITS } = await import(pathToFileURL(path.join(root, "supabase/functions/_shared/stock-csv.mjs")).href);
const H = HEADER.join(",");
const good = `${H}\nCANDLE-L,Main Street,Aisle 7,Back storage shelf C,12,3\nCANDLE-S,Main Street,Aisle 7,,40,\nSOAP-1,Pier Shop,,Stock room,5,1\n`;
const bad = (csv) => checkStockCsv(csv).ok === false;
const hasErr = (csv, field, line) => { const r = checkStockCsv(csv); return r.ok === false && r.errors.some((e) => e.field === field && (line === undefined || e.line === line)); };

const r = checkStockCsv(good);
check("a good file is accepted with every row read exactly (labels, numbers, blank threshold = 0)", r.ok && r.rows.length === 3 && r.rows[0].sku === "CANDLE-L" && r.rows[0].publicLabel === "Aisle 7" && r.rows[0].privateLabel === "Back storage shelf C" && r.rows[0].quantity === 12 && r.rows[0].lowThreshold === 3 && r.rows[1].lowThreshold === 0 && r.rows[2].publicLabel === "");
check("Windows line endings, a byte-order mark, no final newline and blank lines are fine", checkStockCsv(`﻿${good.replace(/\n/g, "\r\n").trimEnd()}\r\n\r\n`).ok);
check("quoted values with commas, quotes and line breaks are read correctly", (() => { const x = checkStockCsv(`${H}\nA1,"Main, Street","Aisle ""7""","Back\nroom",3,1\n`); return x.ok && x.rows[0].location === "Main, Street" && x.rows[0].publicLabel === 'Aisle "7"' && x.rows[0].privateLabel === "Back\nroom"; })());
check("header names are case-insensitive but the order and set are fixed", checkStockCsv(good.replace(H, H.toUpperCase())).ok && hasErr(good.replace(H, "location,sku,public_label,private_label,quantity,low_threshold"), "header") && hasErr(good.replace(H, "sku,location,public_label,private_label,quantity"), "header") && hasErr(`${H},extra\nA,B,C,,1,1\n`, "header"));
check("an empty file, a header only, a non-string and a file with only blank lines are refused", [bad(""), bad("   \n\n"), bad(H), bad(`${H}\n`), bad(null), bad(undefined), bad(5)].every(Boolean));
check("ONE bad row rejects the whole file and nothing is returned for import", (() => { const x = checkStockCsv(`${good}BAD,Main Street,Aisle 1,,abc,1\n`); return x.ok === false && x.rows === undefined && x.errors[0].line === 5 && x.errors[0].field === "quantity"; })());
check("errors name the exact line and field (line 2 sku, line 3 location)", hasErr(`${H}\n,Main,Aisle 1,,1,1\nA,,Aisle 1,,1,1\n`, "sku", 2) && hasErr(`${H}\n,Main,Aisle 1,,1,1\nA,,Aisle 1,,1,1\n`, "location", 3));
check("quantity and threshold must be whole numbers, zero or more, and not absurd", ["-1", "1.5", "1e3", "abc", "", "12345678", "1000001"].every((q) => hasErr(`${H}\nA,Main,Aisle 1,,${q},0\n`, "quantity")) && hasErr(`${H}\nA,Main,Aisle 1,,1,-2\n`, "low_threshold") && checkStockCsv(`${H}\nA,Main,Aisle 1,,0,0\n`).ok);
check("a spot needs a public label, a private label, or both", hasErr(`${H}\nA,Main,,,1,0\n`, "public_label") && checkStockCsv(`${H}\nA,Main,Aisle 1,,1,0\n`).ok && checkStockCsv(`${H}\nA,Main,,Shelf C,1,0\n`).ok);
check("spreadsheet formulas, markup and hidden characters are refused in every text column", ["=SUM(A1)", "+1", "-1", "@cmd", "<b>x</b>", "A\u0000B", "A​B"].every((v) => hasErr(`${H}\n"${v}",Main,Aisle 1,,1,0\n`, "sku") && hasErr(`${H}\nA,"${v}",Aisle 1,,1,0\n`, "location") && hasErr(`${H}\nA,Main,"${v}",,1,0\n`, "public_label") && hasErr(`${H}\nA,Main,Aisle 1,"${v}",1,0\n`, "private_label")));
check("text that is too long is refused (sku 80, location 120, public 80, private 120)", hasErr(`${H}\n${"S".repeat(81)},Main,Aisle 1,,1,0\n`, "sku") && hasErr(`${H}\nA,${"L".repeat(121)},Aisle 1,,1,0\n`, "location") && hasErr(`${H}\nA,Main,${"P".repeat(81)},,1,0\n`, "public_label") && hasErr(`${H}\nA,Main,Aisle 1,${"Q".repeat(121)},1,0\n`, "private_label") && checkStockCsv(`${H}\n${"S".repeat(80)},Main,${"P".repeat(80)},${"Q".repeat(120)},1,0\n`).ok);
check("the same product in the same place twice is refused, ignoring case and spaces around it", hasErr(`${H}\nA1,Main,Aisle 1,,1,0\n a1 ,main,Aisle 2,,2,0\n`, "sku", 3) && checkStockCsv(`${H}\nA1,Main,Aisle 1,,1,0\nA1,Pier,Aisle 2,,2,0\n`).ok);
check("a row with too few or too many values is refused", hasErr(`${H}\nA,Main,Aisle 1,,1\n`, "row") && hasErr(`${H}\nA,Main,Aisle 1,,1,0,9\n`, "row"));
check("an unclosed quote is refused, even when the rest would look valid", bad(`${H}\nA,"Main,Aisle 1,,1,0\n`) && bad(`${H}\nA,Main,Aisle 1,,1,"0\n`));
check("the row limit is enforced and a huge file is refused quickly", (() => { const many = `${H}\n${Array.from({ length: LIMITS.rows + 1 }, (_, i) => `S${i},Main,Aisle 1,,1,0`).join("\n")}\n`; const edge = `${H}\n${Array.from({ length: LIMITS.rows }, (_, i) => `S${i},Main,Aisle 1,,1,0`).join("\n")}\n`; const t = Date.now(); const huge = checkStockCsv("x".repeat(LIMITS.bytes + 1)); const wide = `${H}\n${Array.from({ length: LIMITS.rows }, (_, i) => `${String(i).padStart(80, "S")},${"L".repeat(120)},Aisle 1,,1,0`).join("\n")}\n`; const wideResult = checkStockCsv(wide); return bad(many) && checkStockCsv(edge).ok && huge.ok === false && Date.now() - t < 2000 && wide.length > LIMITS.bytes && wideResult.ok === false && /too big/.test(wideResult.errors[0].message); })());
check("a file full of mistakes reports at most 50 problems", (() => { const x = checkStockCsv(`${H}\n${Array.from({ length: 400 }, (_, i) => `S${i},Main,,,bad,0`).join("\n")}\n`); return x.ok === false && x.errors.length === 50; })());
check("non-English text is kept as written", (() => { const x = checkStockCsv(`${H}\nキャンドル,東京店,通路7,奥の棚,3,1\n`); return x.ok && x.rows[0].publicLabel === "通路7"; })());
if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll stock CSV checks passed.");
