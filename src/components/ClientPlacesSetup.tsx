import { useEffect, useState } from "react";
import { MAX_ACTIVE_PLACES, SPOT_KINDS, checkLowMark, checkPlace, checkSpot, type LocationStockGateway, type Place, type SpotKind, type StockState } from "../lib/locationStock";

// Setup half of "My places" (migration 310): add and edit places, spots and low-stock marks. Every save is one database function that only touches this business's own rows.
// "Private label" is for the business only (for example "back room, shelf 3"); shoppers only ever see the public label.
type Run = (work: () => Promise<void>, done: string) => Promise<boolean>;
const blankPlace = { name: "", address: "", city: "", region: "", country: "" };
const fromPlace = (p: Place) => ({ name: p.name, address: p.address, city: p.city, region: p.region, country: p.country });
const blankSpot = { spotId: "", kind: "shelf" as SpotKind, publicLabel: "", privateLabel: "" };

export function ClientPlacesSetup({ gateway, state, placeId, busy, run, onError }: { gateway: LocationStockGateway; state: StockState; placeId: string; busy: boolean; run: Run; onError: (message: string) => void }) {
  const place = state.places.find((p) => p.id === placeId);
  const [adding, setAdding] = useState(blankPlace);
  const [editing, setEditing] = useState(blankPlace);
  const [spot, setSpot] = useState(blankSpot);
  const [mark, setMark] = useState({ variantId: "", low: "", spotId: "" });
  useEffect(() => { setEditing(place ? fromPlace(place) : blankPlace); setSpot(blankSpot); setMark({ variantId: "", low: "", spotId: "" }); }, [place?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const spotsHere = state.spots.filter((s) => s.locationId === placeId);
  const atLimit = state.places.length >= MAX_ACTIVE_PLACES;

  async function addPlace() {
    const input = { locationId: null, ...adding, isActive: true };
    const checked = checkPlace(input);
    if ("error" in checked) { onError(checked.error); return; }
    if (atLimit) { onError("You can have at most 20 active places. Switch one off first."); return; }
    if (await run(() => gateway.savePlace(input), `Added "${adding.name.trim()}".`)) setAdding(blankPlace);
  }
  async function savePlace(active: boolean, done: string) {
    if (!place) return;
    const input = { locationId: place.id, ...editing, isActive: active };
    const checked = checkPlace(input);
    if ("error" in checked) { onError(checked.error); return; }
    await run(() => gateway.savePlace(input), done);
  }
  async function saveSpot() {
    const input = { locationId: placeId, spotId: spot.spotId || null, kind: spot.kind, publicLabel: spot.publicLabel, privateLabel: spot.privateLabel };
    const checked = checkSpot(input);
    if ("error" in checked) { onError(checked.error); return; }
    if (await run(() => gateway.saveSpot(input), spot.spotId ? "Spot updated." : "Spot added.")) setSpot(blankSpot);
  }
  async function saveMark() {
    if (!placeId || !mark.variantId) { onError("Choose a product."); return; }
    const checked = checkLowMark(mark.low);
    if ("error" in checked) { onError(checked.error); return; }
    await run(() => gateway.setStockSettings({ locationId: placeId, variantId: mark.variantId, lowThreshold: checked.value, spotId: mark.spotId || null }), "Saved.");
  }
  function pickProduct(variantId: string) {
    const row = state.stock.find((s) => s.locationId === placeId && s.variantId === variantId);
    setMark({ variantId, low: row && row.lowThreshold > 0 ? String(row.lowThreshold) : "", spotId: row?.spotId ?? "" });
  }
  const placeFields = (value: typeof blankPlace, set: (next: typeof blankPlace) => void, prefix: string) => (
    <>
      <label className="auth-label" htmlFor={`${prefix}-name`}>Name</label>
      <input className="auth-input" id={`${prefix}-name`} maxLength={120} onChange={(e) => set({ ...value, name: e.target.value })} value={value.name} />
      <label className="auth-label" htmlFor={`${prefix}-address`}>Address <small>(optional)</small></label>
      <input className="auth-input" id={`${prefix}-address`} maxLength={200} onChange={(e) => set({ ...value, address: e.target.value })} value={value.address} />
      <label className="auth-label" htmlFor={`${prefix}-city`}>City <small>(optional)</small></label>
      <input className="auth-input" id={`${prefix}-city`} maxLength={100} onChange={(e) => set({ ...value, city: e.target.value })} value={value.city} />
      <label className="auth-label" htmlFor={`${prefix}-region`}>State or region <small>(optional)</small></label>
      <input className="auth-input" id={`${prefix}-region`} maxLength={100} onChange={(e) => set({ ...value, region: e.target.value })} value={value.region} />
      <label className="auth-label" htmlFor={`${prefix}-country`}>Country code <small>(optional, two capital letters, for example US)</small></label>
      <input className="auth-input" id={`${prefix}-country`} maxLength={2} onChange={(e) => set({ ...value, country: e.target.value.toUpperCase() })} value={value.country} />
    </>
  );

  return (
    <>
      <section className="panel panel-wide" aria-labelledby="setup-add-title" data-testid="setup-add">
        <h2 id="setup-add-title">Add a place</h2>
        <p className="subtle">A shop, a stockroom, a market stall. You can have up to {MAX_ACTIVE_PLACES} active places.</p>
        {atLimit ? <div className="notice-card warning" role="status">You have {MAX_ACTIVE_PLACES} active places. Switch one off to add another.</div> : null}
        <form onSubmit={(event) => { event.preventDefault(); void addPlace(); }}>
          <fieldset className="assistant-fieldset" disabled={busy || atLimit}>
            {placeFields(adding, setAdding, "add-place")}
            <button className="wide-btn" type="submit">{busy ? "Saving..." : "Add this place"}</button>
          </fieldset>
        </form>
      </section>
      {place ? (
        <section className="panel panel-wide" aria-labelledby="setup-edit-title" data-testid="setup-edit">
          <h2 id="setup-edit-title">Edit {place.name}</h2>
          <form onSubmit={(event) => { event.preventDefault(); void savePlace(true, "Place saved."); }}>
            <fieldset className="assistant-fieldset" disabled={busy}>
              {placeFields(editing, setEditing, "edit-place")}
              <button className="wide-btn" type="submit">{busy ? "Saving..." : "Save changes"}</button>
            </fieldset>
          </form>
          <p className="subtle">Switching a place off hides it everywhere. It only works when nothing is in stock there: move the stock or count it down to zero first.</p>
          <button className="icon-btn" disabled={busy} onClick={() => void savePlace(false, `"${place.name}" is switched off.`)} type="button">Switch this place off</button>
        </section>
      ) : null}
      {state.closedPlaces.length > 0 ? (
        <section className="panel panel-wide" aria-labelledby="setup-closed-title" data-testid="setup-closed">
          <h2 id="setup-closed-title">Switched-off places</h2>
          <ul className="assistant-list">{state.closedPlaces.map((p) => (
            <li className="settings-card" key={p.id}>{p.name}{p.city ? ` (${p.city})` : ""}{" "}
              <button className="icon-btn" disabled={busy || atLimit} onClick={() => void run(() => gateway.savePlace({ locationId: p.id, ...fromPlace(p), isActive: true }), `"${p.name}" is back on.`)} type="button">Switch back on</button>
            </li>
          ))}</ul>
        </section>
      ) : null}
      {place ? (
        <>
          <section className="panel panel-wide" aria-labelledby="setup-spots-title" data-testid="setup-spots">
            <h2 id="setup-spots-title">Spots at {place.name}</h2>
            <p className="subtle">A spot is where something sits: an aisle, a shelf, a counter. The public label can be shown to shoppers. The private label is for you only and is never shown to shoppers.</p>
            {spotsHere.length === 0 ? <div className="empty-state">No spots yet.</div> : (
              <ul className="assistant-list">{spotsHere.map((s) => (
                <li className="settings-card" key={s.id}><strong>{SPOT_KINDS.find((k) => k.kind === s.kind)?.label}</strong>: {s.publicLabel || "(no public label)"}{s.privateLabel ? <span className="subtle"> · private: {s.privateLabel}</span> : null}{" "}
                  <button className="icon-btn" disabled={busy} onClick={() => setSpot({ spotId: s.id, kind: s.kind, publicLabel: s.publicLabel, privateLabel: s.privateLabel })} type="button">Edit</button></li>
              ))}</ul>
            )}
            <form onSubmit={(event) => { event.preventDefault(); void saveSpot(); }}>
              <fieldset className="assistant-fieldset" disabled={busy}>
                <h3>{spot.spotId ? "Edit this spot" : "Add a spot"}</h3>
                <label className="auth-label" htmlFor="spot-kind">Kind</label>
                <select className="auth-input" id="spot-kind" onChange={(e) => setSpot({ ...spot, kind: e.target.value as SpotKind })} value={spot.kind}>{SPOT_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}</select>
                <label className="auth-label" htmlFor="spot-public">Public label <small>(shoppers can see it)</small></label>
                <input className="auth-input" id="spot-public" maxLength={80} onChange={(e) => setSpot({ ...spot, publicLabel: e.target.value })} value={spot.publicLabel} />
                <label className="auth-label" htmlFor="spot-private">Private label <small>(only you can see it)</small></label>
                <input className="auth-input" id="spot-private" maxLength={120} onChange={(e) => setSpot({ ...spot, privateLabel: e.target.value })} value={spot.privateLabel} />
                <button className="wide-btn" type="submit">{busy ? "Saving..." : spot.spotId ? "Save this spot" : "Add this spot"}</button>
                {spot.spotId ? <button className="icon-btn" onClick={() => setSpot(blankSpot)} type="button">Cancel editing</button> : null}
              </fieldset>
            </form>
          </section>
          <section className="panel panel-wide" aria-labelledby="setup-mark-title" data-testid="setup-mark">
            <h2 id="setup-mark-title">Low-stock mark and spot</h2>
            <p className="subtle">Pick a product to say when it counts as running low at {place.name}, and where it sits. A mark of 0 means no mark.</p>
            <form onSubmit={(event) => { event.preventDefault(); void saveMark(); }}>
              <fieldset className="assistant-fieldset" disabled={busy}>
                <label className="auth-label" htmlFor="mark-variant">Product</label>
                <select className="auth-input" id="mark-variant" onChange={(e) => pickProduct(e.target.value)} value={mark.variantId}><option value="">Choose a product</option>{state.variants.map((v) => <option key={v.variantId} value={v.variantId}>{v.label}</option>)}</select>
                <label className="auth-label" htmlFor="mark-low">Running low at (free stock at or below this)</label>
                <input className="auth-input" id="mark-low" inputMode="numeric" onChange={(e) => setMark({ ...mark, low: e.target.value })} value={mark.low} />
                <label className="auth-label" htmlFor="mark-spot">Spot</label>
                <select className="auth-input" id="mark-spot" onChange={(e) => setMark({ ...mark, spotId: e.target.value })} value={mark.spotId}><option value="">No spot</option>{spotsHere.map((s) => <option key={s.id} value={s.id}>{s.publicLabel || s.privateLabel}</option>)}</select>
                <button className="wide-btn" type="submit">{busy ? "Saving..." : "Save"}</button>
              </fieldset>
            </form>
          </section>
        </>
      ) : null}
    </>
  );
}
