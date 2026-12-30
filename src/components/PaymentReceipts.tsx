import { useEffect, useState } from "react";
import { Printer, ReceiptText } from "lucide-react";
import { appConfig } from "../lib/appConfig";
import { supabase } from "../lib/supabaseClient";
import { receiptNumber, receiptsFromRows, type PaymentReceipt } from "../lib/planPayment";
import "../styles/receipt.css";

const money = (amount: number, currency: string) => {
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount); } catch { return `${amount.toFixed(2)} ${currency}`; }
};
// Terium's own time, the same as in the message about the payment, so both always show the same day.
const day = (value: string) => new Date(value).toLocaleDateString("en-US", { dateStyle: "long", timeZone: "America/Los_Angeles" });

// Every payment Terium recorded for this client, each with a receipt they can print or save as a PDF.
export function PaymentReceipts({ businessName }: { businessName: string }) {
  const [receipts, setReceipts] = useState<PaymentReceipt[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      if (!supabase) return;
      const result = await supabase.rpc("current_client_payment_receipts");
      if (result.error?.code !== "PGRST202") {
        if (live) { setFailed(Boolean(result.error)); setReceipts(receiptsFromRows(result.data)); }
        return;
      }
      // Until migration draft 55 is applied: the same payments from the history page's function (without a tax line).
      const history = await supabase.rpc("current_client_value_history");
      if (live) { setFailed(Boolean(history.error)); setReceipts(receiptsFromRows((history.data as { payments?: unknown } | null)?.payments)); }
    })();
    return () => { live = false; };
  }, []);

  if (!receipts) return null;
  const open = receipts.find((item) => item.id === openId);

  return (
    <section className="panel panel-wide" data-testid="payment-receipts">
      <div className="panel-title"><ReceiptText size={20} aria-hidden="true" /><div><h2>Payments and receipts</h2><p className="subtle">Every payment we received from you.</p></div></div>
      {failed ? <p className="auth-error" role="alert">Your payments could not be loaded right now. Refresh the page to try again.</p> : receipts.length === 0 ? <p className="subtle">No payments yet.</p> : (
        <div aria-label="Payments and receipts" className="owner-message-list" role="region" tabIndex={0}>
          {receipts.map((item) => (
            <article className="owner-message-card" key={item.id}>
              <div className="owner-message-top"><strong>{money(item.amount, item.currency)}</strong><span>{day(item.paidAt)}</span></div>
              <button aria-expanded={openId === item.id} className="icon-btn" onClick={() => setOpenId(openId === item.id ? "" : item.id)} type="button">{openId === item.id ? "Close receipt" : "Open receipt"}</button>
            </article>
          ))}
        </div>
      )}
      {open ? (
        <article className="receipt-sheet" data-testid="receipt-sheet">
          <h3>Receipt {receiptNumber(open)}</h3>
          <dl>
            <div><dt>From</dt><dd>{appConfig.companyName}</dd></div>
            <div><dt>Paid by</dt><dd>{businessName}</dd></div>
            <div><dt>Date</dt><dd>{day(open.paidAt)}</dd></div>
            <div><dt>For</dt><dd>{open.oneTime ? "One-time amount for a plan change" : "Your plan"}</dd></div>
            {open.paidUntil ? <div><dt>Paid until</dt><dd>{day(open.paidUntil)}</dd></div> : null}
            {open.tax > 0 ? <div><dt>Before tax</dt><dd>{money(open.amount - open.tax, open.currency)}</dd></div> : null}
            {open.tax > 0 ? <div><dt>Sales tax</dt><dd>{money(open.tax, open.currency)}</dd></div> : null}
            <div><dt>Total paid</dt><dd><strong>{money(open.amount, open.currency)}</strong></dd></div>
          </dl>
          <button className="wide-btn receipt-print" onClick={() => window.print()} type="button"><Printer size={16} aria-hidden="true" /> Print or save as PDF</button>
        </article>
      ) : null}
    </section>
  );
}
