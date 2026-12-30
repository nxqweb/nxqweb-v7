import { useMemo, useRef, useState } from "react";
import { BadgeDollarSign } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { formatUsd as formatMoney } from "../lib/format";
import { longDay } from "../lib/paymentDates";
import { checkTax } from "../lib/planPayment";
import { canMarkFirstPayment, checkFirstPayment, paidFirst, PAYMENT_METHODS, STRIPE_LINK_METHOD } from "../lib/firstPayment";

type WaitingClient = { id: string; business_name: string; monthly_price: number; billing_status: string; qa_only: boolean | null };
type PaymentForm = { amount: string; method: string; reference: string; tax: string };

// Owner card on /owner/billing: new clients waiting for their first payment. After the money arrives by hand, the owner records how it came and
// switches billing to Active through a guarded owner function, which also saves the payment to the client's payment list. Nothing is charged, and the client is NOT labeled complimentary.
export function OwnerFirstPayment({ clients, saidPaid, onDone }: { clients: WaitingClient[]; saidPaid: Record<string, string>; onDone: (message: string) => Promise<void> | void }) {
  const waiting = useMemo(() => paidFirst(clients.filter(canMarkFirstPayment), saidPaid), [clients, saidPaid]);
  const [forms, setForms] = useState<Record<string, PaymentForm>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const keys = useRef<Record<string, string>>({}); // one key per client, so a second try after a lost answer never saves the money twice

  if (waiting.length === 0) return null;
  const formFor = (c: WaitingClient): PaymentForm => forms[c.id] ?? { amount: Number(c.monthly_price) > 0 ? String(Number(c.monthly_price)) : "", method: "", reference: "", tax: "" };
  const setForm = (c: WaitingClient, patch: Partial<PaymentForm>) => setForms((all) => ({ ...all, [c.id]: { ...formFor(c), ...patch } }));

  async function mark(client: WaitingClient) {
    if (!supabase || busyId) return;
    const checked = checkFirstPayment(formFor(client));
    if (!checked.ok) { setErrors((e) => ({ ...e, [client.id]: checked.error })); return; }
    const tax = checkTax(formFor(client).tax, checked.amount);
    if (!tax.ok) { setErrors((e) => ({ ...e, [client.id]: tax.error })); return; }
    setErrors((e) => ({ ...e, [client.id]: "" }));
    const sure = window.confirm([
      `Mark the first payment as received for ${client.business_name}?`,
      "",
      `${formatMoney(checked.amount)} via ${checked.method}${tax.tax > 0 ? `, of which ${formatMoney(tax.tax)} is sales tax` : ""}.`,
      "Billing switches to Active and the client can request their website. They count as a paying customer.",
      "This does not charge anyone and does not approve the client.",
    ].join("\n"));
    if (!sure) return;
    setBusyId(client.id);
    keys.current[client.id] ??= crypto.randomUUID();
    let result = await supabase.rpc("owner_record_payment", {
      target_client_id: client.id, payment_key: keys.current[client.id], payment_amount: checked.amount, payment_method: checked.method, payment_tax: tax.tax, payment_months: 1,
      payment_reference: checked.reference || null, one_time_for_plan_change: null,
    });
    const taxSaved = !result.error;
    // Until draft 69 is applied: the function that only knows a first payment, without the next payment date.
    if (result.error?.code === "PGRST202") {
      result = await supabase.rpc("owner_record_first_payment", {
        target_client_id: client.id,
        payment_amount: checked.amount,
        payment_method: checked.method === STRIPE_LINK_METHOD ? "Other" : checked.method,
        payment_reference: checked.reference || null,
      });
    }
    // Until migration 333 is applied that function does not exist: switch billing on with a note, as before.
    if (result.error?.code === "PGRST202") {
      result = await supabase.rpc("owner_set_client_billing_state", {
        target_client_id: client.id,
        next_billing_status: "active",
        next_billing_provider: "manual",
        billing_note: checked.note,
      });
    }
    // The tax only changes what the receipt shows, so a problem here never undoes the payment.
    const saved = result.data as { already_applied?: boolean; payment_record_id?: string; next_payment_at?: string } | null;
    const taxMissing = tax.tax > 0 && !taxSaved && !result.error && saved?.already_applied !== true
      && (!saved?.payment_record_id || Boolean((await supabase.rpc("owner_set_payment_tax", { target_payment_id: saved.payment_record_id, target_tax_amount: tax.tax })).error));
    setBusyId(null);
    if (result.error) { setErrors((e) => ({ ...e, [client.id]: "Billing could not be switched on. Nothing changed. Refresh and try again." })); return; }
    const repeated = saved?.already_applied === true;
    await onDone(repeated ? `${client.business_name}: billing was already Active, so nothing was added.` : `${client.business_name}: first payment recorded, billing is Active.${saved?.next_payment_at ? ` Next payment: ${longDay(saved.next_payment_at)}.` : ""}${taxMissing ? " The sales tax could not be saved, so the receipt shows only the total." : ""}`);
  }

  return (
    <section className="panel panel-wide" aria-labelledby="first-payment-title" data-testid="owner-first-payment">
      <div className="panel-title">
        <BadgeDollarSign size={20} />
        <div>
          <h2 id="first-payment-title">Waiting for a first payment</h2>
          <p className="subtle">When a new client has paid you by hand, record how the money came and switch their billing on. Nothing is charged here.</p>
        </div>
      </div>
      <div aria-label="Clients who have not paid yet" className="owner-message-list" role="region" tabIndex={0}>
        {waiting.map((client) => {
          const form = formFor(client);
          const busy = busyId === client.id;
          return (
            <article className="owner-message-card" key={client.id}>
              <div className="owner-message-top">
                <strong>{client.business_name}</strong>
                <span>Plan price: {formatMoney(Number(client.monthly_price || 0))}/month</span>
              </div>
              {saidPaid[client.id] ? <p className="subtle"><strong>Says they paid on {longDay(saidPaid[client.id])}.</strong> Check that the money is there, then mark it.</p> : null}
              <div className="setup-form-grid">
                <label><span>Amount received</span><input className="auth-input" inputMode="decimal" maxLength={12} value={form.amount} disabled={busy} onChange={(e) => setForm(client, { amount: e.target.value })} /></label>
                <label><span>Of that, sales tax (optional)</span><input className="auth-input" inputMode="decimal" maxLength={12} value={form.tax} disabled={busy} onChange={(e) => setForm(client, { tax: e.target.value })} /></label>
                <label><span>How it arrived</span><select className="auth-input" value={form.method} disabled={busy} onChange={(e) => setForm(client, { method: e.target.value })}><option value="">Choose...</option>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
                <label><span>Reference (optional)</span><input className="auth-input" maxLength={80} value={form.reference} disabled={busy} onChange={(e) => setForm(client, { reference: e.target.value })} /></label>
              </div>
              {errors[client.id] ? <p className="auth-error" role="alert">{errors[client.id]}</p> : null}
              <button className="wide-btn" type="button" disabled={Boolean(busyId)} onClick={() => void mark(client)}>{busy ? "Saving..." : "Mark first payment received"}</button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
