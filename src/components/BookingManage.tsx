import { useEffect, useRef, useState } from "react";
import type { ManageApi } from "../lib/bookingManage";
import { cleanBookingCode, cleanBookingEmail, friendlyManageError, type ManageLookup } from "../lib/bookingManageRules";

// A small section at the bottom of the public booking page: "Already asked? Check or cancel your request." Needs the request code and the email used.
// `prefill` (set by the "Check my status" button right after a request) opens the section with the code and email filled in and looks the request up at once.
export function BookingManage({ api, slug, prefill = null }: { api: ManageApi; slug: string; prefill?: { code: string; email: string; nonce: number } | null }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<ManageLookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!prefill) return;
    setCode(prefill.code); setEmail(prefill.email); setOpen(true);
    void find(prefill.code, prefill.email).then(() => sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    // find is a plain function of this render; the lookup must run once per button press (nonce), not on every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);

  async function find(codeValue: string = code, emailValue: string = email) {
    setMessage(""); setError(""); setResult(null);
    const c = cleanBookingCode(codeValue); const e = cleanBookingEmail(emailValue);
    if (!c || !e) { setError("Enter the request code (it looks like BOOK-ABCDEF123456) and the email you used."); return; }
    setBusy(true);
    try {
      const found = await api.lookup(slug, c, e);
      if (!found.found) setError(friendlyManageError("could not find that booking"));
      else setResult(found);
    } catch (err) { setError(friendlyManageError(err instanceof Error ? err.message : "")); }
    finally { setBusy(false); }
  }

  async function cancel() {
    const c = cleanBookingCode(code); const e = cleanBookingEmail(email);
    if (!c || !e || !window.confirm("Cancel this request? This cannot be undone.")) return;
    setMessage(""); setError(""); setBusy(true);
    try {
      await api.cancel(slug, c, e);
      setResult(await api.lookup(slug, c, e));
      setMessage("Your request was cancelled. The business was not messaged; they will see it the next time they look.");
    } catch (err) { setError(friendlyManageError(err instanceof Error ? err.message : "")); }
    finally { setBusy(false); }
  }

  if (!open) return <p className="subtle"><button className="icon-btn" type="button" onClick={() => setOpen(true)}>Already sent a request? Check or cancel it</button></p>;
  return (
    <section className="panel panel-wide" data-testid="booking-manage" aria-labelledby="manage-title" ref={sectionRef}>
      <h2 id="manage-title">Check or cancel your request</h2>
      <p className="subtle">Enter the request code you were given and the email you used.</p>
      <label className="auth-label" htmlFor="manage-code"><span>Request code</span></label>
      <input id="manage-code" className="auth-input" autoComplete="off" maxLength={30} value={code} disabled={busy} onChange={(ev) => setCode(ev.target.value)} />
      <label className="auth-label" htmlFor="manage-email"><span>Email</span></label>
      <input id="manage-email" className="auth-input" type="email" autoComplete="email" maxLength={254} value={email} disabled={busy} onChange={(ev) => setEmail(ev.target.value)} />
      <button className="wide-btn" type="button" disabled={busy} onClick={() => void find()}>{busy ? "Working..." : "Find my request"}</button>
      {result && result.found ? (
        <div data-testid="booking-manage-result" role="status">
          <p><strong>{result.service || "Your request"}</strong> on {new Date(result.startsAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short", timeZone: result.timezone })}</p>
          <p>Status: <strong>{result.statusLabel}</strong></p>
          {result.canCancel ? <button className="icon-btn" type="button" disabled={busy} onClick={() => void cancel()}>Cancel this request</button> : <p className="subtle">This one cannot be cancelled here. Please contact the business.</p>}
        </div>
      ) : null}
      {message ? <p className="subtle" role="status">{message}</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </section>
  );
}
