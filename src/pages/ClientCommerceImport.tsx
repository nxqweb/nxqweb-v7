import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, FileSpreadsheet, PackagePlus } from "lucide-react";
import { CommerceNav } from "../components/CommerceNav";
import { csvFile, downloadFile } from "../lib/csv";
import { fieldLabels, fromHeadings, guessColumns, ownedFrom, planImport, runImport, type Columns, type Field, type ImportResult, type Owned } from "../lib/productImport";
import { maxSheetRows, readSheet, SheetProblem, type SheetRows } from "../lib/sheetFile";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import "../styles/product-import.css";

// "Bring in a spreadsheet": pick a file, check what we made of it, press one button. The file is read right here in the browser and never uploaded; every product becomes a private draft
// through the same call the Products page uses, so the store's rules and limits stay the same.
type Usage = { products_remaining?: number; start_products_left?: number };
type Result = ImportResult & { asked: number };

const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one = "product", many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const fields = Object.keys(fieldLabels) as Field[];
const example = () => downloadFile("example-products.csv", csvFile([
  ["Product name", "Price", "Old price", "How many", "SKU", "Category", "Size", "Description"],
  ["Lavender candle", "18.00", "", 25, "LAV-1", "Candles", "Small", "Burns for about 40 hours."],
  ["Lavender candle", "26.00", "", 12, "LAV-2", "Candles", "Large", ""],
  ["Linen towel", "14.50", "19.00", 40, "TOW-1", "Kitchen > Towels", "", "Washes well at 60 degrees."],
]));

function ColumnPicker({ heads, columns, onChange }: { heads: string[]; columns: Columns; onChange: (next: Columns) => void }) {
  const pick = (field: Field, slot: number, value: string) => {
    const own = [...columns[field]];
    if (value === "") own.splice(slot, 1); else own[slot] = Number(value);
    // A column can only be one thing, so it leaves the place it had before.
    const next = Object.fromEntries(fields.map((key) => [key, key === field ? own : columns[key].filter((column) => String(column) !== value)])) as Columns;
    onChange(next);
  };
  return (
    <div className="product-import-columns">
      {fields.flatMap((field) => {
        const slots = field === "option" ? Math.min(3, columns.option.length + 1) : 1;
        return Array.from({ length: slots }, (_, slot) => (
          <label className="auth-label" key={`${field}-${slot}`}>
            <span>{fieldLabels[field]}{slot ? ` (${slot + 1})` : ""}{field === "name" || field === "price" ? " (needed)" : ""}</span>
            <select className="auth-input" onChange={(event) => pick(field, slot, event.target.value)} value={columns[field][slot] ?? ""}>
              <option value="">Not in my file</option>
              {heads.map((head, column) => <option key={column} value={column}>{head || `Column ${column + 1}`}</option>)}
            </select>
          </label>
        ));
      })}
    </div>
  );
}

export function ClientCommerceImport() {
  const [ready, setReady] = useState(false);
  const [owned, setOwned] = useState<Owned | null>(null);
  const [allowed, setAllowed] = useState<number | null>(null); // null: could not be checked, the database still guards it
  const [fileName, setFileName] = useState("");
  const [sheet, setSheet] = useState<SheetRows | null>(null);
  const [columns, setColumns] = useState<Columns | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [asked, setAsked] = useState<"" | "sending" | "sent" | "failed">("");
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  // What the store has already (so nothing comes in twice) and how many products may still be added.
  const loadStore = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) { setError("Your store is temporarily unavailable. Nothing was changed."); return false; }
    const session = await supabase.auth.getSession();
    if (!session.data.session) { window.location.replace("/portal/login"); return false; }
    const [catalog, usage] = await Promise.all([supabase.rpc("get_my_commerce_catalog"), supabase.rpc("get_commerce_usage_summary", { target_client_id: null })]);
    if (catalog.error || !catalog.data) { setError("We could not check which products you already have, so nothing can be brought in right now. Please try again in a moment."); setReady(false); return false; }
    setOwned(ownedFrom((catalog.data as { products?: Parameters<typeof ownedFrom>[0] }).products ?? []));
    const left = usage.error ? null : usage.data as Usage | null;
    setAllowed(typeof left?.products_remaining === "number" ? Math.max(0, left.products_remaining) + Math.max(0, left.start_products_left ?? 0) : null);
    setReady(true);
    return true;
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the first read from the database
  useEffect(() => { void loadStore(); }, [loadStore]);

  const running = progress !== null;
  useEffect(() => { // closing the tab halfway would stop the import
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function open(file: File | undefined) {
    if (!file || running) return;
    setError(""); setResult(null); setAsked(""); setSheet(null); setColumns(null); setFileName(file.name); setReading(true);
    try {
      const found = fromHeadings(await readSheet(file.name, new Uint8Array(await file.arrayBuffer())));
      setSheet(found);
      setColumns(guessColumns(found.rows));
      window.setTimeout(() => heading.current?.focus(), 0);
    } catch (problem) {
      setError(problem instanceof SheetProblem ? problem.message : "This file could not be read. Save it as .xlsx or CSV and try again.");
    }
    setReading(false);
  }

  const complete = Boolean(columns?.name.length && (columns.price.length || columns.sale.length));
  const plan = useMemo(() => (sheet && columns && complete && owned ? planImport(sheet, columns, owned) : null), [sheet, columns, complete, owned]);
  const products = plan ? plan.products.slice(0, allowed ?? undefined) : [];
  const over = plan ? plan.products.length - products.length : 0;

  async function bringIn() {
    if (!supabase || running || products.length === 0) return;
    setError(""); setResult(null);
    setProgress({ done: 0, of: products.length });
    const outcome = await runImport(supabase, products, (done) => setProgress({ done, of: products.length }));
    setResult({ ...outcome, asked: products.length });
    // Read again what is in the store now: products that made it are skipped the next time, also when only their answer got lost.
    await loadStore();
    setProgress(null);
    window.setTimeout(() => heading.current?.focus(), 0);
  }

  async function askForMore() {
    if (!supabase || asked === "sending" || asked === "sent") return;
    setAsked("sending");
    const total = plan?.products.length ?? 0;
    const sent = await supabase.rpc("send_client_portal_message", { message_text: `[More products request] I have ${plural(total)} to bring in from a spreadsheet, and my plan lets me add ${allowed ?? 0} right now.\n\nPlease raise my limit. If it costs extra, tell me the price first. I have not agreed to pay anything yet.` });
    setAsked(sent.error ? "failed" : "sent");
  }

  const downloadLeftOut = () => plan && downloadFile("lines-to-check.csv", csvFile([["Line", "Product", "Why it was left out"], ...plan.leftOut.map((item) => [item.line, item.name, item.why])]));
  const heads = sheet?.rows[0] ?? [];

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <CommerceNav />
        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <FileSpreadsheet size={22} />
            <div>
              <h1>Bring in a spreadsheet</h1>
              <p className="subtle">Add your whole product list at once from Excel, Google Sheets, or another shop.</p>
            </div>
          </div>
          <a className="icon-btn" href="/client/commerce/products"><ArrowLeft size={16} /> Products</a>
        </div>

        <div className="notice-card">Everything comes in as a private draft. Customers see nothing until you press Make visible on the Live store page. Your file is read on your own device and is not uploaded.</div>
        {error ? <div className="auth-error" role="alert">{error} {owned === null ? <button className="icon-btn" onClick={() => { setError(""); void loadStore(); }} type="button">Try again</button> : null}</div> : null}

        <section className="panel panel-wide" data-testid="import-file">
          <div className="panel-title"><FileSpreadsheet size={20} /><div><h2>1. Pick your file</h2><p className="subtle">An Excel (.xlsx) or CSV file. The first line has the column names, and every product or size has its own line. Files saved from Shopify, WooCommerce, Square and Etsy work as they are.</p></div></div>
          <label className="product-import-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void open(event.dataTransfer.files[0]); }}>
            <strong>{reading ? "Reading your file..." : fileName || "Choose a file, or drop it here"}</strong>
            <span className="subtle">Up to 15 MB and {maxSheetRows.toLocaleString("en-US")} lines</span>
            <input accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={reading || running || !ready} onChange={(event) => { void open(event.target.files?.[0]); event.target.value = ""; }} type="file" />
          </label>
          <button className="icon-btn" onClick={example} type="button"><Download size={16} /> Download an example sheet</button>
        </section>

        {sheet && columns ? <section className="panel panel-wide" data-testid="import-check">
          <div className="panel-title"><PackagePlus size={20} /><div>
            <h2 ref={heading} tabIndex={-1}>{result && !running ? "Done" : "2. Check it"}</h2>
            <p className="subtle">Nothing is saved until you press the button below.</p>
          </div></div>

          {result && !running ? <div className={result.saved ? "auth-success" : "auth-error"} data-testid="import-result" role="status">
            {result.saved ? `${plural(result.saved)} ${result.saved === 1 ? "is" : "are"} in your store as ${result.saved === 1 ? "a private draft" : "private drafts"}.` : "No products came in."}
            {result.failed.length ? result.limit ? ` You reached the number of new products your plan allows, so ${plural(result.failed.length)} stayed in your file.` : ` ${plural(result.failed.length)} could not be saved. Press the button below to try only those again.` : ""}
            {result.uncategorized ? ` ${plural(result.uncategorized)} came in without ${result.uncategorized === 1 ? "its" : "their"} category. You can set it on the Categories page.` : ""}
          </div> : null}
          {result?.saved && !running ? <p className="panel-actions"><a className="wide-btn" href="/client/commerce/images">Add photos</a> <a className="icon-btn" href="/client/commerce/live">Show them in my store</a> <a className="icon-btn" href="/client/commerce/products">See my products</a></p> : null}

          <details className="product-import-details" open={complete ? undefined : true}>
            <summary>{complete ? "Which column is what (change it if we got it wrong)" : "Tell us which column has the name and the price"}</summary>
            <ColumnPicker columns={columns} heads={heads} onChange={setColumns} />
          </details>

          {sheet.more ? <p className="notice-card">Your file has more than {maxSheetRows.toLocaleString("en-US")} lines. Only the first {maxSheetRows.toLocaleString("en-US")} are used. Put the rest in a second file.</p> : null}
          {plan?.notes.map((note) => <p className="notice-card" key={note}>{note}</p>)}

          {plan && products.length ? <>
            <h3>{plural(products.length)} ready to bring in</h3>
            <div className="table-wrap"><table className="product-import-table">
              <thead><tr><th scope="col">Product</th><th scope="col">Price</th><th scope="col">In stock</th><th scope="col">Category</th></tr></thead>
              <tbody>{products.slice(0, 8).map((product) => {
                const prices = product.options.map((option) => option.price);
                const low = Math.min(...prices), high = Math.max(...prices);
                const counted = product.options.filter((option) => option.stock !== null);
                return <tr key={product.line}>
                  <td><strong>{product.name}</strong>{product.options.length > 1 ? <small>{product.options.slice(0, 6).map((option) => option.title).join(", ")}{product.options.length > 6 ? ` and ${product.options.length - 6} more` : ""}</small> : null}</td>
                  <td>{low === high ? money(low) : `${money(low)} to ${money(high)}`}{product.compareAt !== null && product.compareAt > low ? <small><s>{money(product.compareAt)}</s></small> : null}</td>
                  <td data-label="In stock:">{counted.length ? counted.reduce((sum, option) => sum + (option.stock ?? 0), 0).toLocaleString("en-US") : "Not counted"}</td>
                  <td>{product.category.join(", ") || "None"}</td>
                </tr>;
              })}</tbody>
            </table></div>
            {products.length > 8 ? <p className="subtle">And {plural(products.length - 8, "more product")}.</p> : null}
          </> : null}

          {over > 0 ? <div className="notice-card" data-testid="import-limit">
            <p>{products.length ? `Your plan lets you add ${plural(allowed ?? 0)} right now, so the first ${products.length.toLocaleString("en-US")} come in and ${over.toLocaleString("en-US")} wait in your file. You can bring in the same file again later. What you already have is skipped.` : `You already added all the new products your plan allows for now. ${plural(over)} wait in your file.`}</p>
            {asked === "sent" ? <p role="status">We got your request. Your team answers in your messages, with the price first if there is one.</p> : <button className="icon-btn" disabled={asked === "sending"} onClick={() => void askForMore()} type="button">{asked === "sending" ? "Sending..." : "Ask for room for all of them"}</button>}
            {asked === "failed" ? <p role="alert">We could not send your request. Please try again in a moment.</p> : null}
          </div> : null}

          {plan?.leftOut.length ? <details className="product-import-details" data-testid="import-left-out" open={products.length === 0 && !result ? true : undefined}>
            <summary>{plural(plan.leftOut.length, "line")} left out, and why</summary>
            <ul>{plan.leftOut.slice(0, 20).map((item) => <li key={item.line}>Line {item.line}, <strong>{item.name}</strong>: {item.why}</li>)}</ul>
            {plan.leftOut.length > 20 ? <p className="subtle">And {plan.leftOut.length - 20} more. The list below has them all.</p> : null}
            <button className="icon-btn" onClick={downloadLeftOut} type="button"><Download size={16} /> Download this list</button>
          </details> : null}

          {plan && plan.products.length === 0 && !result ? <p className="empty-state">There is nothing new to bring in from this file.</p> : null}
          {progress ? <div role="status"><p>Bringing in {plural(progress.of)}. {progress.done.toLocaleString("en-US")} done. Please keep this page open.</p><progress aria-label="Products brought in" className="product-import-progress" max={progress.of} value={progress.done} /></div> : null}
          {products.length ? <button className="wide-btn" disabled={running} onClick={() => void bringIn()} type="button">{running ? "Bringing them in..." : `Bring in ${plural(products.length)}`}</button> : null}
        </section> : null}
      </section>
    </main>
  );
}
