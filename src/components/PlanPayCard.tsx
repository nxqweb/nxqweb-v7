import { useEffect, useState, type ReactNode } from "react";
import { CreditCard } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { formatUsd } from "../lib/format";
import { planPayHref, planPaymentFromRow, type PlanPaymentOptions } from "../lib/planPayment";

type Props = { price: number; onAskForLink: () => Promise<boolean>; paidButton?: ReactNode; firstPayment?: boolean };

// Tells a client what their plan costs and where to pay for it. Shows nothing when no payment is due.
// Until the owner has saved a payment link (or migration draft 55 is applied) the client asks for one with one press instead.
export function PlanPayCard({ price, onAskForLink, paidButton, firstPayment = true }: Props) {
  const [options, setOptions] = useState<PlanPaymentOptions | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [ask, setAsk] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  useEffect(() => {
    let live = true;
    (async () => {
      const [result, auth] = supabase ? await Promise.all([supabase.rpc("current_client_payment_options"), supabase.auth.getSession()]) : [null, null];
      if (!live) return;
      setEmail(auth?.data.session?.user.email ?? null);
      setOptions(result && !result.error ? planPaymentFromRow(result.data) : null);
      setLoaded(true);
    })();
    return () => { live = false; };
  }, []);

  if (!loaded) return null;
  if (options?.due === false) return paidButton ? <>{paidButton}</> : null;
  const amount = options?.amount || price;
  const href = options ? planPayHref(options, email) : null;

  async function askForLink() {
    if (ask === "sending" || ask === "sent") return;
    setAsk("sending");
    setAsk((await onAskForLink()) ? "sent" : "failed");
  }

  return (
    <div className="notice-card plan-pay-card" data-testid="plan-pay-card">
      <strong>{amount > 0 ? `${formatUsd(amount)} a month` : "Your plan's price is agreed with you"}{options?.planName ? ` for ${options.planName}` : ""}</strong>
      <p>{amount > 0 ? "Plus sales tax where it applies. " : ""}{firstPayment ? "Your first month is paid up front, and a person switches your plan on when it arrives." : "A person checks every payment and updates your account when it arrives."} You find your receipt on the <a href="/client/billing">Billing page</a>.</p>
      {options?.payNote ? <p className="plan-pay-note">{options.payNote}</p> : null}
      <div className="client-control-row">
        {href
          ? <a className="wide-btn" data-testid="plan-pay-link" href={href} rel="noopener noreferrer" target="_blank"><CreditCard size={16} aria-hidden="true" /> Pay for my plan</a>
          : <button className="wide-btn" data-testid="plan-pay-ask" disabled={ask === "sending" || ask === "sent"} onClick={() => void askForLink()} type="button">{ask === "sent" ? "Asked. We reply in your messages." : ask === "sending" ? "Sending..." : "Ask for a payment link"}</button>}
        {paidButton}
      </div>
      {ask === "failed" ? <p className="auth-error" role="alert">That did not send. Please try again.</p> : null}
    </div>
  );
}
