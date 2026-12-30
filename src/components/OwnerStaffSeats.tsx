import { useEffect, useState } from "react";
import { UsersRound } from "lucide-react";
import { productTiers } from "../lib/productCatalog";
import { supabase } from "../lib/supabaseClient";

type Seats = { plans: { tier: string; seats: string }[]; inUse: number; businesses: number };

function readSeats(value: unknown): Seats | null {
  const row = value as { plans?: { tier: string; seats: number }[]; in_use?: number; businesses?: number } | null;
  if (!Array.isArray(row?.plans)) return null;
  return { plans: row.plans.map((plan) => ({ tier: plan.tier, seats: String(plan.seats) })), inUse: row.in_use ?? 0, businesses: row.businesses ?? 0 };
}

// Owner card on /owner/billing: how many staff logins each plan includes. 0 means none. Hidden until migration draft 76 is applied.
export function OwnerStaffSeats() {
  const [form, setForm] = useState<Seats | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => { const result = supabase ? await supabase.rpc("owner_staff_seats") : null; if (live && result && !result.error) setForm(readSeats(result.data)); })();
    return () => { live = false; };
  }, []);
  if (!form) return null;

  async function save() {
    if (!supabase || !form || busy) return;
    setError(""); setMessage("");
    if (form.plans.some((plan) => !/^\d{1,3}$/.test(plan.seats.trim()))) { setError("Type a whole number for each plan, 0 for none."); return; }
    setBusy(true);
    const result = await supabase.rpc("owner_save_staff_seats", { plans: form.plans.map((plan) => ({ tier: plan.tier, seats: Number(plan.seats) })) });
    setBusy(false);
    if (result.error) { setError("The numbers could not be saved. Nothing changed."); return; }
    setForm(readSeats(result.data) ?? form);
    setMessage("Saved. It counts right away.");
  }

  return (
    <section aria-labelledby="staff-seats-title" className="panel panel-wide" data-testid="owner-staff-seats">
      <div className="panel-title"><UsersRound aria-hidden="true" size={20} /><div><h2 id="staff-seats-title">Staff logins in each plan</h2><p className="subtle">How many people a client can add next to their own login. 0 switches it off for that plan, also for people who are already on a team. A smaller number keeps everybody who is in, but nobody new can be added. In use now: {form.inUse}, at {form.businesses} {form.businesses === 1 ? "business" : "businesses"}.</p></div></div>
      <div className="setup-form-grid">
        {form.plans.map((plan) => <label key={plan.tier}><span>{productTiers.find((tier) => tier.key === plan.tier)?.name ?? plan.tier}</span><input className="auth-input" disabled={busy} inputMode="numeric" maxLength={3} onChange={(event) => { setForm({ ...form, plans: form.plans.map((p) => (p.tier === plan.tier ? { ...p, seats: event.target.value } : p)) }); setMessage(""); }} value={plan.seats} /></label>)}
      </div>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      <button className="wide-btn" disabled={busy} onClick={() => void save()} type="button">{busy ? "Saving..." : "Save staff logins"}</button>
    </section>
  );
}
