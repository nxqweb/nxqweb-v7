import { useState } from "react";
import { Mail } from "lucide-react";
import type { CustomerEmails, CustomerEmailsApi } from "../lib/bookingEmails";

// One small card on the booking screen: may customers get an email when the business answers? (draft 72)
export function BookingCustomerEmails({ api, value, onChange }: { api: CustomerEmailsApi; value: CustomerEmails; onChange: (next: CustomerEmails) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(on: boolean) {
    setBusy(true); setError("");
    try { onChange(await api.save(on)); } catch { setError("That could not be saved right now. Please try again shortly."); }
    setBusy(false);
  }
  return (
    <section className="panel panel-wide" data-testid="booking-customer-emails" aria-labelledby="customer-emails-title">
      <h2 id="customer-emails-title"><Mail size={18} /> Emails to your customers</h2>
      <label className="settings-card assistant-switch"><span>Email customers when I confirm, decline or cancel</span><input type="checkbox" checked={value.on} disabled={busy} onChange={(event) => void save(event.target.checked)} /></label>
      <p className="subtle">They get one short email with the service, the time and their request code. It goes out three minutes after you answer, so you can still fix a wrong click. Customers who left only a phone number still need a call.</p>
      {value.on && !value.working ? <p className="subtle" role="status" data-testid="booking-emails-not-yet"><strong>No emails go out yet.</strong> We have not switched email on, so please tell customers yourself for now.</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </section>
  );
}
