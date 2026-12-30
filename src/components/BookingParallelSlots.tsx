import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { friendlyParallelSlotsError, parallelSlotsMax, parallelSlotsMin, parseParallelSlots, type ParallelSlotsApi } from "../lib/bookingParallel";

// One small card on the booking screen: how many customers can be booked for the same time. 1 = you work alone (nothing changes).
export function BookingParallelSlots({ api }: { api: ParallelSlotsApi }) {
  const [saved, setSaved] = useState<number | null>(null);
  const [value, setValue] = useState("1");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    api.load().then((n) => { if (live) { setSaved(n); setValue(String(n)); } }).catch(() => { if (live) setError("Your setting could not be loaded right now. Please try again shortly."); });
    return () => { live = false; };
  }, [api]);

  async function save() {
    setMessage(""); setError("");
    const n = parseParallelSlots(value);
    if (n === null) { setError(`Choose a whole number from ${parallelSlotsMin} to ${parallelSlotsMax}.`); return; }
    setBusy(true);
    try {
      const next = await api.save(n);
      setSaved(next); setValue(String(next));
      setMessage(next === 1 ? "Saved. One customer per time." : `Saved. Up to ${next} customers can be booked for the same time.`);
    } catch (e) {
      setError(friendlyParallelSlotsError(e instanceof Error ? e.message : ""));
    } finally { setBusy(false); }
  }

  return (
    <section className="panel panel-wide" data-testid="booking-parallel" aria-labelledby="parallel-title">
      <h2 id="parallel-title"><Users size={18} /> People at the same time</h2>
      <p className="subtle">How many customers can be booked for the same time. Set it to the number of people working at once. Leave it at 1 if you work alone.</p>
      <label className="auth-label" htmlFor="parallel-slots"><span>People at the same time (1 to {parallelSlotsMax})</span></label>
      <input id="parallel-slots" className="auth-input" type="number" inputMode="numeric" min={parallelSlotsMin} max={parallelSlotsMax} step={1} value={value} disabled={saved === null || busy} onChange={(e) => setValue(e.target.value)} />
      <button className="wide-btn" type="button" disabled={saved === null || busy} onClick={() => void save()}>{busy ? "Saving..." : "Save"}</button>
      {message ? <p className="subtle" role="status">{message}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </section>
  );
}
