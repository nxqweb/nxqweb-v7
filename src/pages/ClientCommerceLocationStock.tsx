import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Boxes } from "lucide-react";
import {
  BADGE_LABELS, CHANGE_KINDS, REASON_LABELS, checkChange, checkTransfer, freeOf, friendlyStockError, newStockKey, stockBadge,
  type ChangeKind, type LocationStockGateway, type StockState,
} from "../lib/locationStock";
import { ClientPlacesSetup } from "../components/ClientPlacesSetup";

// "My places": how many of each product are at each of the business's places (shop, stockroom, market stall). The business counts and records changes; every change is logged and
// stock can never go below zero or below what open orders hold. Selling does not take stock from a place yet. Shoppers never see these numbers.
const EMPTY: StockState = { places: [], closedPlaces: [], spots: [], variants: [], stock: [], movements: [] };
export function ClientCommerceLocationStock({ gateway }: { gateway: LocationStockGateway | null }) {
  const [state, setState] = useState<StockState>(EMPTY);
  const [loaded, setLoaded] = useState(false); const [loadFinished, setLoadFinished] = useState(false); const [refreshWarning, setRefreshWarning] = useState(false);
  const [busy, setBusy] = useState(false); const [notice, setNotice] = useState(""); const [error, setError] = useState("");
  const [placeId, setPlaceId] = useState("");
  const [change, setChange] = useState({ variantId: "", kind: "received" as ChangeKind, amount: "", note: "" });
  const [move, setMove] = useState({ variantId: "", toId: "", qty: "", note: "" });
  const keyRef = useRef(newStockKey()); const moveKeyRef = useRef(newStockKey());

  const reload = useCallback(async () => {
    if (!gateway) { setLoadFinished(true); return true; }
    try { const next = await gateway.load(); setState(next); setLoaded(true); setRefreshWarning(false); setLoadFinished(true); return true; }
    catch { setRefreshWarning(true); setLoadFinished(true); return false; }
  }, [gateway]);
  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => { if (state.places.length > 0 && !state.places.some((p) => p.id === placeId)) setPlaceId(state.places[0].id); }, [state.places, placeId]);

  const variantName = (id: string) => state.variants.find((v) => v.variantId === id)?.label || "Product";
  const placeName = (id: string) => state.places.find((p) => p.id === id)?.name || "Place";
  const rowsHere = useMemo(() => state.variants.map((variant) => ({ variant, row: state.stock.find((s) => s.locationId === placeId && s.variantId === variant.variantId) })), [state, placeId]);
  const lowList = useMemo(() => state.stock.filter((row) => { const b = stockBadge(row); return b === "low" || (b === "out" && row.lowThreshold > 0); }), [state.stock]);

  async function run(work: () => Promise<void>, done: string) {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (failure) { setError(friendlyStockError(failure instanceof Error ? failure.message : "")); setBusy(false); return false; }
    const refreshed = await reload();
    setNotice(refreshed ? done : `${done} (The page could not be refreshed. Press "Try again" below.)`);
    setBusy(false); return true;
  }
  async function saveChange() {
    if (!gateway) return;
    const row = state.stock.find((s) => s.locationId === placeId && s.variantId === change.variantId);
    if (!placeId || !change.variantId) { setError("Choose a place and a product."); return; }
    const checked = checkChange(change.kind, change.amount, row);
    if ("error" in checked) { setError(checked.error); return; }
    const ok = await run(() => gateway.change({ locationId: placeId, variantId: change.variantId, kind: change.kind, amount: checked.amount, note: change.note.trim(), key: keyRef.current }), "Saved. The change is in your log below.");
    if (ok) { keyRef.current = newStockKey(); setChange({ ...change, amount: "", note: "" }); }
  }
  async function saveMove() {
    if (!gateway) return;
    const source = state.stock.find((s) => s.locationId === placeId && s.variantId === move.variantId);
    const checked = checkTransfer(placeId, move.toId, move.qty, source);
    if ("error" in checked) { setError(checked.error); return; }
    if (!move.variantId) { setError("Choose a product."); return; }
    const ok = await run(() => gateway.transfer({ fromId: placeId, toId: move.toId, variantId: move.variantId, qty: checked.qty, note: move.note.trim(), key: moveKeyRef.current }), `Moved ${checked.qty} to ${placeName(move.toId)}. Both places are in your log below.`);
    if (ok) { moveKeyRef.current = newStockKey(); setMove({ ...move, qty: "", note: "" }); }
  }
  const header = (
    <div className="panel-title panel-title-row">
      <div className="panel-title"><Boxes size={22} /><div><h1>My places</h1><p className="subtle">How many of each product you have at each place.</p></div></div>
      <a className="icon-btn" href="/client/commerce/inventory"><ArrowLeft size={16} /> Inventory</a>
    </div>
  );
  if (!gateway) return <main className="nxq-page"><section className="portal-shell">{header}<div className="empty-state" role="status">Stock by place is not switched on for your account yet.</div></section></main>;

  return (
    <main className="nxq-page"><section className="portal-shell stock-places">
      {header}
      <div className="notice-card"><strong>How it works</strong><p>You count and record changes here. Every change is logged, and stock can never go below zero or below what open orders are holding. Shoppers never see these numbers.
        Selling a product does not take stock from a place yet.</p></div>
      {!loadFinished ? <div className="empty-state" role="status">Loading...</div> : null}
      {loadFinished && !loaded ? <div className="auth-error" role="alert">Your places could not be loaded right now. Please try again shortly.<div><button className="icon-btn" onClick={() => { setLoadFinished(false); void reload(); }} type="button">Try again</button></div></div> : null}
      {loaded && refreshWarning ? <div className="notice-card warning" role="alert">The latest changes could not be loaded, so what you see may be out of date. <button className="icon-btn" onClick={() => void reload()} type="button">Try again</button></div> : null}
      <div aria-live="polite">{notice ? <div className="auth-success" role="status" data-testid="stock-notice">{notice}</div> : null}</div>
      {error ? <div className="auth-error" role="alert" data-testid="stock-error">{error}</div> : null}
      {loaded && state.places.length === 0 ? <div className="empty-state" data-testid="stock-no-places">No places yet. Add your first one below (a shop, a stockroom or a market stall).</div> : null}
      {loaded && state.places.length > 0 ? (
        <>
          {lowList.length > 0 ? (
            <section className="notice-card warning" aria-labelledby="stock-low-title" data-testid="stock-low">
              <h2 id="stock-low-title">Running low</h2>
              <ul>{lowList.map((row) => <li key={`${row.locationId}-${row.variantId}`}>{variantName(row.variantId)} at {placeName(row.locationId)}: {freeOf(row)} free</li>)}</ul>
            </section>
          ) : null}
          <section className="panel panel-wide" aria-labelledby="stock-place-title">
            <h2 id="stock-place-title">Stock at a place</h2>
            <label className="auth-label" htmlFor="stock-place">Place</label>
            <select className="auth-input" id="stock-place" onChange={(event) => setPlaceId(event.target.value)} value={placeId}>{state.places.map((p) => <option key={p.id} value={p.id}>{p.name}{p.city ? ` (${p.city})` : ""}</option>)}</select>
            {rowsHere.length === 0 ? <div className="empty-state">No products yet.</div> : (
              <div className="stock-table-wrap"><table data-testid="stock-table">
                <caption className="sr-only">Stock at {placeName(placeId)}</caption>
                <thead><tr><th scope="col">Product</th><th scope="col">On hand</th><th scope="col">Held for orders</th><th scope="col">Free</th><th scope="col">Status</th></tr></thead>
                <tbody>{rowsHere.map(({ variant, row }) => (
                  <tr key={variant.variantId}>
                    <th scope="row">{variant.label}</th><td>{row?.quantity ?? 0}</td><td>{row?.reserved ?? 0}</td><td>{row ? freeOf(row) : 0}</td>
                    <td><span className="scan-pill">{BADGE_LABELS[row ? stockBadge(row) : "out"]}</span></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </section>
          <section className="panel panel-wide" aria-labelledby="stock-change-title">
            <h2 id="stock-change-title">Record a change</h2>
            <form onSubmit={(event) => { event.preventDefault(); void saveChange(); }}>
              <fieldset className="assistant-fieldset" disabled={busy}>
                <label className="auth-label" htmlFor="stock-variant">Product</label>
                <select className="auth-input" id="stock-variant" onChange={(event) => setChange({ ...change, variantId: event.target.value })} value={change.variantId}><option value="">Choose a product</option>{state.variants.map((v) => <option key={v.variantId} value={v.variantId}>{v.label}</option>)}</select>
                <label className="auth-label" htmlFor="stock-kind">What happened (at {placeName(placeId)})</label>
                <select className="auth-input" id="stock-kind" onChange={(event) => setChange({ ...change, kind: event.target.value as ChangeKind })} value={change.kind}>{CHANGE_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
                <label className="auth-label" htmlFor="stock-amount">{CHANGE_KINDS.find((k) => k.kind === change.kind)?.hint}</label>
                <input className="auth-input" id="stock-amount" inputMode="numeric" onChange={(event) => setChange({ ...change, amount: event.target.value })} value={change.amount} />
                <label className="auth-label" htmlFor="stock-note">Note <small>(optional)</small></label>
                <input className="auth-input" id="stock-note" maxLength={500} onChange={(event) => setChange({ ...change, note: event.target.value })} value={change.note} />
                <button className="wide-btn" type="submit">{busy ? "Saving..." : "Save this change"}</button>
              </fieldset>
            </form>
          </section>
          {state.places.length > 1 ? (
            <section className="panel panel-wide" aria-labelledby="stock-move-title">
              <h2 id="stock-move-title">Move stock to another place</h2>
              <p className="subtle">Takes free stock from {placeName(placeId)} and adds it to the place you choose, in one step.</p>
              <form onSubmit={(event) => { event.preventDefault(); void saveMove(); }}>
                <fieldset className="assistant-fieldset" disabled={busy}>
                  <label className="auth-label" htmlFor="move-variant">Product</label>
                  <select className="auth-input" id="move-variant" onChange={(event) => setMove({ ...move, variantId: event.target.value })} value={move.variantId}><option value="">Choose a product</option>{state.variants.map((v) => <option key={v.variantId} value={v.variantId}>{v.label}</option>)}</select>
                  <label className="auth-label" htmlFor="move-to">Move to</label>
                  <select className="auth-input" id="move-to" onChange={(event) => setMove({ ...move, toId: event.target.value })} value={move.toId}><option value="">Choose a place</option>{state.places.filter((p) => p.id !== placeId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <label className="auth-label" htmlFor="move-qty">How many</label>
                  <input className="auth-input" id="move-qty" inputMode="numeric" onChange={(event) => setMove({ ...move, qty: event.target.value })} value={move.qty} />
                  <label className="auth-label" htmlFor="move-note">Note <small>(optional)</small></label>
                  <input className="auth-input" id="move-note" maxLength={500} onChange={(event) => setMove({ ...move, note: event.target.value })} value={move.note} />
                  <button className="wide-btn" type="submit">{busy ? "Moving..." : "Move it"}</button>
                </fieldset>
              </form>
            </section>
          ) : null}
          <section className="panel panel-wide" aria-labelledby="stock-log-title">
            <h2 id="stock-log-title">Recent changes</h2>
            {state.movements.length === 0 ? <div className="empty-state">Nothing recorded yet.</div> : (
              <ul className="assistant-list" data-testid="stock-log">{state.movements.map((m) => (
                <li className="settings-card" key={m.id}><strong>{REASON_LABELS[m.reason] ?? "Changed"}</strong> {m.delta > 0 ? `+${m.delta}` : m.delta !== 0 ? String(m.delta) : ""} · {variantName(m.variantId)} at {placeName(m.locationId)} · now {m.quantityAfter}
                  <span className="subtle"> {m.createdAt ? new Date(m.createdAt).toLocaleString() : ""}</span>{m.note ? <p className="subtle">{m.note}</p> : null}</li>
              ))}</ul>
            )}
          </section>
        </>
      ) : null}
      {loaded ? <ClientPlacesSetup busy={busy} gateway={gateway} onError={(message) => { setNotice(""); setError(message); }} placeId={placeId} run={run} state={state} /> : null}
    </section></main>
  );
}
