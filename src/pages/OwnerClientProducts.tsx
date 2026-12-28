import { plainError } from "../lib/plainError";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { ownerProductChoices, productFamilyCatalog, productTiers } from "../lib/productCatalog";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import {
  PRODUCT_STATUSES, createClientProductsGateway, savedWords, sourceWords, statusWords, validProductNote,
  type OwnerClientProduct,
} from "../lib/clientProducts";
import { everyRow } from "../lib/everyRow";

type ClientOption = { id: string; business_name: string };

// Which products each client has (migration 312). A client without Booking is refused on every booking path; here the owner adds, pauses or cancels one product.
export function OwnerClientProducts() {
  const gateway = supabase ? createClientProductsGateway(supabase) : null;
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [pickId, setPickId] = useState("");
  const [rows, setRows] = useState<OwnerClientProduct[]>([]);
  const [product, setProduct] = useState("booking");
  const [tier, setTier] = useState("starter");
  const [status, setStatus] = useState("active");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const loadSeq = useRef(0); // only the newest client's answer may fill the list (quick switching must never show the previous client's rows)

  useEffect(() => {
    let live = true;
    (async () => {
      if (!supabase || !isSupabaseConfigured) { setError("Supabase is not configured."); setLoading(false); return; }
      const list = await everyRow((from, to) => supabase!.from("clients").select("id, business_name").order("business_name").order("id").range(from, to));
      if (!live) return;
      if (list.error) setError("Could not load the client list."); else setClients((list.data || []) as ClientOption[]);
      setLoading(false);
    })();
    return () => { live = false; };
  }, []);

  async function loadRows(id: string) {
    const seq = ++loadSeq.current;
    setRows([]);
    if (!id || !gateway) return;
    setBusy(true); setError("");
    try { const next = await gateway.list(id); if (seq === loadSeq.current) setRows(next); }
    catch (e) { if (seq === loadSeq.current) setError(e instanceof Error ? plainError(e.message) : "Could not load this client's products."); }
    if (seq === loadSeq.current) setBusy(false);
  }

  async function save() {
    if (!gateway || !pickId) return;
    if (status !== "active" && !window.confirm(`${status === "paused" ? "Pause" : "Cancel"} ${nameOf(product)} for ${picked?.business_name || "this client"}? They can no longer use it right away (their data is kept).`)) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const saved = await gateway.set(pickId, product, tier, status, note);
      setMessage(savedWords(saved));
      setNote("");
      setRows(await gateway.list(pickId));
    } catch (e) {
      setError(e instanceof Error ? plainError(e.message) : "That did not work.");
    }
    setBusy(false);
  }

  const picked = clients.find((c) => c.id === pickId);
  const nameOf = (slug: string) => productFamilyCatalog.find((f) => f.slug === slug)?.name || slug;

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <div className="portal-header">
          <div>
            <p className="eyebrow">Owner</p>
            <h1>Products per client</h1>
            <p className="subtle">A client can have a website, a store and booking in any mix, and can only use what you switched on. Pausing a product closes it at once and keeps the data. This page never changes the monthly price.</p>
          </div>
          <div className="stat-card">
            <span>Clients</span>
            <strong>{clients.length}</strong>
            <a className="wide-btn" href="/owner"><ArrowLeft size={16} /> Back to owner</a>
          </div>
        </div>

        {error ? <div className="notice-card error" role="alert">{error}</div> : null}
        {message ? <div className="notice-card success" role="status">{message}</div> : null}

        <section className="panel panel-wide">
          <div className="panel-title"><h2>Choose a client</h2></div>
          <label className="field">Client
            <select value={pickId} onChange={(e) => { setPickId(e.target.value); setMessage(""); setProduct("booking"); void loadRows(e.target.value); }}>
              <option value="">{loading ? "Loading..." : "Choose a client"}</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.business_name}</option>)}
            </select>
          </label>
        </section>

        {pickId ? (
          <section className="panel panel-wide">
            <div className="panel-title"><h2>{picked?.business_name || "This client"} has</h2></div>
            {rows.length === 0 ? <p className="subtle">{busy ? "Loading..." : "No products yet."}</p> : rows.map((row) => (
              <article className="approval-card" data-testid="client-product-row" key={row.product}>
                <div className="approval-top"><span>{nameOf(row.product)}</span><span>{row.tier}</span></div>
                <p className="subtle">{statusWords(row.status)}. {sourceWords(row.source)}.{row.note ? ` Note: ${row.note}` : ""}</p>
              </article>
            ))}
          </section>
        ) : null}

        {pickId ? (
          <section className="panel panel-wide">
            <div className="panel-title"><h2>Add or change a product</h2></div>
            <label className="field">Product
              <select value={product} onChange={(e) => setProduct(e.target.value)}>
                {ownerProductChoices(rows.map((row) => row.product)).map((f) => <option key={f.slug} value={f.slug}>{f.name}</option>)}
              </select>
            </label>
            <label className="field">Plan level
              <select value={tier} onChange={(e) => setTier(e.target.value)}>
                {productTiers.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
              </select>
            </label>
            <label className="field">Status
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {PRODUCT_STATUSES.map((s) => <option key={s} value={s}>{s === "active" ? "On" : s === "paused" ? "Paused" : "Cancelled"}</option>)}
              </select>
            </label>
            <label className="field">Note (optional, up to 300 characters)
              <input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button className="wide-btn" type="button" disabled={busy || !validProductNote(note)} onClick={() => void save()}>Save</button>
            <p className="subtle">A product you set here is never overwritten when the client changes their main plan.</p>
          </section>
        ) : null}
      </section>
    </main>
  );
}
