import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { checkAllowances, keptPercent, readAllowances, type AllowanceForm, type PlanAllowance } from "../lib/aiAllowances";
import { formatUsd } from "../lib/format";
import { supabase } from "../lib/supabaseClient";

// Owner card on /owner/billing: how much AI each plan includes, at our cost. Clients only ever see a percentage. Hidden until migration draft 54 is applied.
export function OwnerAiAllowances() {
  const [form, setForm] = useState<AllowanceForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      const result = supabase ? await supabase.rpc("owner_get_ai_allowances") : null;
      if (live && result && !result.error) setForm(readAllowances(result.data));
    })();
    return () => { live = false; };
  }, []);
  if (!form) return null;
  const change = (tier: string, patch: Partial<PlanAllowance>) => { setForm({ ...form, plans: form.plans.map((p) => (p.tier === tier ? { ...p, ...patch } : p)) }); setMessage(""); };

  async function save() {
    if (!supabase || !form || busy) return;
    setError(""); setMessage("");
    const checked = checkAllowances(form);
    if (!checked.ok) { setError(checked.error); return; }
    setBusy(true);
    const result = await supabase.rpc("owner_save_ai_allowances", { plans: checked.plans, pack_usable_cents: checked.packUsableCents });
    setBusy(false);
    if (result.error) { setError("The amounts could not be saved. Nothing changed."); return; }
    setForm(readAllowances(result.data) ?? form);
    setMessage("Saved. It counts from the next AI use on.");
  }

  return (
    <section aria-labelledby="ai-allowance-title" className="panel panel-wide" data-testid="owner-ai-allowances">
      <div className="panel-title"><Sparkles aria-hidden="true" size={20} /><div><h2 id="ai-allowance-title">AI in each plan</h2><p className="subtle">The most AI you pay for, per client and month. When it is used up the AI stops and the client can ask for more. Empty means the small limit from before.</p></div></div>
      {form.plans.map((plan) => {
        const kept = keptPercent(plan.price, plan.month); const keptFirst = keptPercent(plan.price, plan.first);
        return (
          <fieldset className="setup-form-grid" disabled={busy} key={plan.tier} style={{ border: 0, padding: 0, margin: "0 0 16px" }}>
            <legend><strong>{plan.name}{plan.price ? `, ${formatUsd(plan.price)} a month` : ""}</strong></legend>
            <label><span>First month, in dollars</span><input className="auth-input" inputMode="decimal" maxLength={8} onChange={(event) => change(plan.tier, { first: event.target.value })} value={plan.first} />{keptFirst !== null ? <small>You keep {keptFirst}% before other costs</small> : null}</label>
            <label><span>Every month after, in dollars</span><input className="auth-input" inputMode="decimal" maxLength={8} onChange={(event) => change(plan.tier, { month: event.target.value })} value={plan.month} />{kept !== null ? <small>You keep {kept}% before other costs</small> : null}</label>
          </fieldset>
        );
      })}
      <label className="field">Extra AI: a client pays {formatUsd(form.packPrice)}, of that goes to the AI (dollars)
        <input className="auth-input" disabled={busy} inputMode="decimal" maxLength={8} onChange={(event) => { setForm({ ...form, packCost: event.target.value }); setMessage(""); }} value={form.packCost} />
      </label>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      <button className="wide-btn" disabled={busy} onClick={() => void save()} type="button">{busy ? "Saving..." : "Save AI amounts"}</button>
    </section>
  );
}
