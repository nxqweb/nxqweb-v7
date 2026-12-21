import { useState } from "react";
import { Undo2 } from "lucide-react";
import { formatMoneyIn as formatMoney } from "../lib/format";
import { refundCardOrder, refundError } from "../lib/storeCardAccount";
import { toMinorUnits } from "../lib/storeCard";

// Sends a card payment back, all of it or a part. The money really moves, so it always asks once more before it does.
export function OrderRefund({ orderId, orderNumber, currency, total, refunded, sent, onDone }: {
  orderId: string; orderNumber: string; currency: string; total: number; refunded: number; sent: boolean; onDone: (message: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const left = Math.max(0, Math.round((total - refunded) * 100) / 100);
  if (left <= 0) return null;

  async function refund() {
    const part = amount.trim() ? toMinorUnits(amount, currency) : null;
    const leftMinor = toMinorUnits(String(left), currency);
    if (amount.trim() && part === null) { setError("Type an amount like 12.50, or leave the box empty to refund everything."); return; }
    if (part !== null && leftMinor !== null && part > leftMinor) { setError(`The most you can refund is ${formatMoney(left, currency)}.`); return; }
    const whole = part === null || part === leftMinor;
    const words = whole ? formatMoney(left, currency) : formatMoney(part / (toMinorUnits("1", currency) ?? 100), currency);
    const effect = !whole ? "The order stays open." : sent ? "The order keeps its shipping status." : "This also cancels the order and puts the items back on sale.";
    if (!window.confirm(`Refund ${words} to the customer's card for order ${orderNumber}? ${effect} This cannot be undone.`)) return;
    setBusy(true); setError("");
    const answer = await refundCardOrder(orderId, whole ? null : part);
    setBusy(false);
    if (!answer.ok) { setError(refundError(answer)); return; }
    setAmount("");
    await onDone(`${words} is on its way back to the customer's card for ${orderNumber}. Banks can take 5 to 10 days to show it.`);
  }

  return (
    <article className="settings-card" data-testid="order-refund" style={{ marginTop: "1rem" }}>
      <span>Refund to the customer's card</span>
      <div className="setup-form-grid">
        <label><span>Amount (empty = all {formatMoney(left, currency)})</span><input className="auth-input" inputMode="decimal" autoComplete="off" disabled={busy} value={amount} placeholder={String(left)} onChange={(event) => { setAmount(event.target.value); setError(""); }} /></label>
      </div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      <button className="icon-btn" type="button" disabled={busy} onClick={() => void refund()}><Undo2 size={16} /> {busy ? "Sending the refund..." : "Refund"}</button>
    </article>
  );
}
