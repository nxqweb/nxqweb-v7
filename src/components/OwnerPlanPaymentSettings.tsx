import { useEffect, useState } from "react";
import { CreditCard } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { isPlanPaymentLink, isTestPaymentLink } from "../lib/planPayment";

type Settings = { starter_url: string; growth_url: string; intelligence_url: string; pay_note: string };
const empty: Settings = { starter_url: "", growth_url: "", intelligence_url: "", pay_note: "" };
const plans = [["starter_url", "Starter, $50 a month"], ["growth_url", "Growth, $100 a month"], ["intelligence_url", "Intelligence, $150 a month"]] as const;
const fromRow = (row: unknown): Settings => {
  const value = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.keys(empty).map((key) => [key, typeof value[key] === "string" ? value[key] : ""])) as Settings;
};

// Owner card on /owner/billing: one Stripe payment link per plan. New clients see the link for their own plan. Hidden until migration draft 55 is applied.
export function OwnerPlanPaymentSettings() {
  const [form, setForm] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      const result = supabase ? await supabase.rpc("owner_plan_payment_settings") : null;
      if (live && result && !result.error) setForm(fromRow(result.data));
    })();
    return () => { live = false; };
  }, []);

  if (!form) return null;
  const change = (key: keyof Settings, value: string) => { setForm({ ...form, [key]: value }); setMessage(""); };

  async function save() {
    if (!supabase || !form || busy) return;
    setError(""); setMessage("");
    const wrong = plans.find(([key]) => form[key].trim() && !isPlanPaymentLink(form[key]));
    if (wrong) { setError(`${wrong[1]}: use a Stripe payment link that starts with https://buy.stripe.com/.`); return; }
    if (/[<>]/.test(form.pay_note)) { setError("The note cannot contain < or >."); return; }
    setBusy(true);
    const result = await supabase.rpc("owner_plan_payment_settings", { new_settings: form });
    setBusy(false);
    if (result.error) { setError("The payment links could not be saved. Nothing changed."); return; }
    setForm(fromRow(result.data));
    setMessage("Saved. New clients see this right away.");
  }

  return (
    <section className="panel panel-wide" aria-labelledby="plan-links-title" data-testid="owner-plan-payment-settings">
      <div className="panel-title"><CreditCard size={20} aria-hidden="true" /><div><h2 id="plan-links-title">How clients pay you</h2><p className="subtle">Make one monthly payment link per plan in Stripe and paste it here. Each client sees only the link for their own plan. Check that the price in Stripe matches.</p></div></div>
      {plans.map(([key, label]) => (
        <label className="field" key={key}>{label}
          <input className="auth-input" disabled={busy} inputMode="url" maxLength={160} onChange={(event) => change(key, event.target.value)} placeholder="https://buy.stripe.com/..." value={form[key]} />
          {isTestPaymentLink(form[key]) ? <small>This is a Stripe test link. It takes no real money.</small> : null}
        </label>
      ))}
      <label className="field">Other ways to pay, in your words (optional)
        <textarea className="auth-input" disabled={busy} maxLength={400} onChange={(event) => change("pay_note", event.target.value)} rows={2} value={form.pay_note} />
      </label>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      <button className="wide-btn" disabled={busy} onClick={() => void save()} type="button">{busy ? "Saving..." : "Save payment links"}</button>
    </section>
  );
}
