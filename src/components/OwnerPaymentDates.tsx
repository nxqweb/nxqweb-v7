import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock } from "lucide-react";
import { plainError } from "../lib/plainError";
import { useShortList } from "../lib/shortList";
import { supabase } from "../lib/supabaseClient";
import { ListFinder, ListMore } from "./ListFinder";
import { formatStatus, formatUsd } from "../lib/format";
import { PAYMENT_METHODS } from "../lib/firstPayment";
import { checkPayment, longDay, nextPaymentLine, paymentDatesFromRows, type OneTimeAmount, type PaymentDateRow, type PaymentForm } from "../lib/paymentDates";

const noRows: PaymentDateRow[] = [];
const rowText = (row: PaymentDateRow) => row.businessName;
type Open = { row: PaymentDateRow; kind: "month" | "once" | "date"; once?: OneTimeAmount };

// Owner card on /owner/billing: who pays when, and one form to record money that arrived. Hidden until migration draft 69 is applied (the older buttons below stay until then).
export function OwnerPaymentDates({ onLoaded, onSaved }: { onLoaded: (ready: boolean) => void; onSaved: () => Promise<void> | void }) {
  const [rows, setRows] = useState<PaymentDateRow[] | null>(null);
  const list = useShortList(rows ?? noRows, rowText);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [form, setForm] = useState<PaymentForm>({ amount: "", tax: "", method: "", reference: "", months: "1" });
  const [date, setDate] = useState("");
  const [byItself, setByItself] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const key = useRef("");

  const load = useCallback(async () => {
    const result = supabase ? await supabase.rpc("owner_payment_dates") : null;
    if (!result || result.error?.code === "PGRST202") { onLoaded(false); return; }
    setFailed(Boolean(result.error));
    setRows(paymentDatesFromRows(result.data));
    onLoaded(!result.error);
  }, [onLoaded]);
  useEffect(() => { void load(); }, [load]);

  if (!rows) return null;

  function start(next: Open) {
    if (busy) return;
    const same = open?.row.clientId === next.row.clientId && open.kind === next.kind && open.once?.id === next.once?.id;
    setOpen(same ? null : next); setError(""); setMessage("");
    key.current = crypto.randomUUID(); // one key per opened form, so pressing twice saves the money once
    setForm({ amount: String(next.once?.amount ?? (next.row.monthlyPrice || "")), tax: "", method: "", reference: "", months: "1" });
    setDate(next.row.nextPaymentAt ? next.row.nextPaymentAt.slice(0, 10) : ""); setByItself(next.row.paysByItself);
  }

  async function save() {
    if (!supabase || !open || busy) return;
    setError("");
    let done: string;
    let result;
    if (open.kind === "date") {
      setBusy(true);
      result = await supabase.rpc("owner_set_next_payment", { target_client_id: open.row.clientId, next_payment_on: date || null, client_pays_by_itself: byItself });
      done = `${open.row.businessName}: saved.`;
    } else {
      const checked = checkPayment(form);
      if (!checked.ok) { setError(checked.error); return; }
      setBusy(true);
      result = await supabase.rpc("owner_record_payment", {
        target_client_id: open.row.clientId, payment_key: key.current, payment_amount: checked.amount, payment_method: checked.method, payment_tax: checked.tax,
        payment_months: open.once ? 1 : checked.months, payment_reference: checked.reference || null, one_time_for_plan_change: open.once?.id ?? null,
      });
      const next = (result.data as { next_payment_at?: string } | null)?.next_payment_at;
      done = `${open.row.businessName}: ${formatUsd(checked.amount)} recorded, and they get a receipt.${!open.once && next ? ` Next payment: ${longDay(next)}.` : ""}`;
    }
    setBusy(false);
    if (result.error) { setError(plainError(result.error.message)); return; }
    setOpen(null); setMessage(done);
    await Promise.all([load(), onSaved()]);
  }

  const change = (patch: Partial<PaymentForm>) => { setForm((current) => ({ ...current, ...patch })); setError(""); };

  return (
    <section className="panel panel-wide" aria-labelledby="payment-dates-title" data-testid="owner-payment-dates">
      <div className="panel-title"><CalendarClock size={20} aria-hidden="true" /><div><h2 id="payment-dates-title">Who pays when</h2><p className="subtle">Clients who pay by hand are reminded three days before, on the day, and when they are late. Card clients are never reminded. Nothing is charged here.</p></div></div>
      {message ? <p className="auth-success" role="status">{message}</p> : null}
      {failed ? <p className="auth-error" role="alert">The payment dates could not be loaded. Refresh to try again.</p> : rows.length === 0 ? <p className="subtle">No paying clients yet. They show up here after their first payment.</p> : (
        <><ListFinder label="Find a client" list={list} />
        <div className="owner-message-list open-list">
          {list.shown.map((row) => {
            const line = nextPaymentLine(row);
            const active = open?.row.clientId === row.clientId ? open : null;
            return (
              <article className="owner-message-card" key={row.clientId}>
                <div className="owner-message-top"><strong>{row.businessName}</strong><span>{formatUsd(row.monthlyPrice)}/month{row.status === "active" ? "" : ` · ${formatStatus(row.status)}`}</span></div>
                <p>{line.late ? <strong>{line.text}</strong> : line.text}{row.lastPaidAt ? ` · last paid ${longDay(row.lastPaidAt)}` : ""}</p>
                <div className="client-control-row">
                  <button aria-expanded={active?.kind === "month"} className="icon-btn" disabled={busy} onClick={() => start({ row, kind: "month" })} type="button">Record a payment</button>
                  {row.oneTime.map((once) => <button aria-expanded={active?.once?.id === once.id} className="icon-btn" disabled={busy} key={once.id} onClick={() => start({ row, kind: "once", once })} type="button">One-time {formatUsd(once.amount)} is paid</button>)}
                  <button aria-expanded={active?.kind === "date"} className="icon-btn" disabled={busy} onClick={() => start({ row, kind: "date" })} type="button">Change the date</button>
                </div>
                {active ? (
                  <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                    {active.kind === "date" ? (
                      <div className="setup-form-grid">
                        <label><span>Next payment on</span><input className="auth-input" disabled={busy} onChange={(event) => setDate(event.target.value)} type="date" value={date} /></label>
                        <label className="look-check"><input checked={byItself} disabled={busy} onChange={(event) => setByItself(event.target.checked)} type="checkbox" /><span><strong>Their card is charged every month by Stripe</strong><small>Then they are never reminded. Only you hear it when a payment is missing.</small></span></label>
                      </div>
                    ) : (
                      <div className="setup-form-grid">
                        <label><span>Amount received</span><input className="auth-input" disabled={busy} inputMode="decimal" maxLength={12} onChange={(event) => change({ amount: event.target.value })} value={form.amount} /></label>
                        <label><span>Of that, sales tax (optional)</span><input className="auth-input" disabled={busy} inputMode="decimal" maxLength={12} onChange={(event) => change({ tax: event.target.value })} value={form.tax} /></label>
                        <label><span>How it arrived</span><select className="auth-input" disabled={busy} onChange={(event) => change({ method: event.target.value })} value={form.method}><option value="">Choose...</option>{PAYMENT_METHODS.map((method) => <option key={method}>{method}</option>)}</select></label>
                        {active.kind === "month" ? <label><span>Months it pays for</span><select className="auth-input" disabled={busy} onChange={(event) => change({ months: event.target.value })} value={form.months}>{Array.from({ length: 12 }, (_, index) => <option key={index}>{index + 1}</option>)}</select></label> : null}
                        <label><span>Reference (optional)</span><input className="auth-input" disabled={busy} maxLength={80} onChange={(event) => change({ reference: event.target.value })} value={form.reference} /></label>
                      </div>
                    )}
                    {error ? <p className="auth-error" role="alert">{error}</p> : null}
                    <button className="wide-btn" disabled={busy} type="submit">{busy ? "Saving..." : active.kind === "date" ? "Save the date" : "Save this payment"}</button>
                  </form>
                ) : null}
              </article>
            );
          })}
        </div>
        <ListMore list={list} /></>
      )}
    </section>
  );
}
