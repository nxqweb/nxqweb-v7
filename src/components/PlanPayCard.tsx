import { useCallback, useEffect, useState } from "react";
import { CreditCard } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { activationRequestMessage } from "../lib/assistantAnswers";
import { formatUsd } from "../lib/format";
import { tellPortalChanged } from "../lib/portalChanged";
import { activationLabel, payMemoryKey, payStep, planPayHref, planPaymentFromRow, readPayMemory, type PayMemory, type PlanPaymentOptions } from "../lib/planPayment";

type Props = { price: number; send: (message: string) => Promise<boolean>; askMessage: string; firstPayment?: boolean };
type SendState = "idle" | "sending" | "sent" | "failed";

const CHANGED = "nxq-plan-pay-changed"; // the portal can show this card twice on one page
const kept = new Map<string, string>(); // for a browser that blocks storage: remembered while this page is open
const remembered = (key: string) => { try { return window.localStorage.getItem(key) ?? kept.get(key) ?? null; } catch { return kept.get(key) ?? null; } };
function remember(key: string, memory: PayMemory) {
  kept.set(key, JSON.stringify(memory));
  try { window.localStorage.setItem(key, JSON.stringify(memory)); } catch { /* kept in memory above */ }
  window.dispatchEvent(new Event(CHANGED));
}

// When the client last said "I have paid". undefined: it could not be read.
async function lastSaidPaid(clientId: string): Promise<string | null | undefined> {
  if (!supabase || !clientId) return undefined;
  try {
    const result = await supabase.from("client_messages").select("created_at").eq("client_id", clientId).eq("sender_type", "client").like("message", `${activationLabel}%`).order("created_at", { ascending: false }).limit(1);
    return result.error || !Array.isArray(result.data) ? undefined : result.data[0]?.created_at ?? null;
  } catch { return undefined; }
}

// Tells a client what their plan costs and where to pay for it. Shows nothing when no payment is due.
// Until the owner has saved a payment link (or migration draft 55 is applied) the client asks for one with one press instead.
// The first payment starts a monthly one, so once it was opened or reported the pay button steps aside (payStep in lib/planPayment.ts).
export function PlanPayCard({ price, send, askMessage, firstPayment = true }: Props) {
  const [options, setOptions] = useState<PlanPaymentOptions | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [saidPaidAt, setSaidPaidAt] = useState<string | null | undefined>(undefined);
  const [memory, setMemory] = useState<PayMemory>(readPayMemory(null));
  const [loaded, setLoaded] = useState(false);
  const [ask, setAsk] = useState<SendState>("idle");
  const [paid, setPaid] = useState<SendState>("idle");
  const [again, setAgain] = useState<"idle" | "working" | "failed">("idle");

  useEffect(() => {
    let live = true;
    (async () => {
      const [result, auth] = supabase ? await Promise.all([supabase.rpc("current_client_payment_options"), supabase.auth.getSession()]) : [null, null];
      const user = auth?.data.session?.user;
      const own = supabase && user ? await supabase.from("clients").select("id").eq("auth_user_id", user.id).maybeSingle() : null;
      const id = typeof own?.data?.id === "string" ? own.data.id : "";
      const said = await lastSaidPaid(id);
      if (!live) return;
      setEmail(user?.email ?? null);
      setClientId(id);
      setSaidPaidAt(said);
      setMemory(readPayMemory(remembered(payMemoryKey(id))));
      setOptions(result && !result.error ? planPaymentFromRow(result.data) : null);
      setLoaded(true);
    })();
    return () => { live = false; };
  }, []);

  const reread = useCallback(() => setMemory(readPayMemory(remembered(payMemoryKey(clientId)))), [clientId]);
  useEffect(() => {
    // "storage" is the same client in another tab of this browser.
    window.addEventListener(CHANGED, reread);
    window.addEventListener("storage", reread);
    return () => { window.removeEventListener(CHANGED, reread); window.removeEventListener("storage", reread); };
  }, [reread]);

  // Back from the payment page: look a few times if the payment has arrived, so the plan shows as on without a reload.
  const waiting = loaded && firstPayment && options?.due === true && options.byItself && ["opened", "checking"].includes(payStep(memory, saidPaidAt));
  useEffect(() => {
    if (!waiting || !supabase) return;
    let live = true, looks = 0;
    const look = async () => {
      if (document.visibilityState !== "visible" || looks >= 40) return;
      looks += 1;
      const result = await supabase!.rpc("current_client_payment_options");
      const next = result.error ? null : planPaymentFromRow(result.data);
      if (live && next && !next.due) { setOptions((current) => (current ? { ...current, due: false } : next)); tellPortalChanged(); }
    };
    const timer = window.setInterval(() => void look(), 15_000);
    const now = () => void look();
    document.addEventListener("visibilitychange", now);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", now); };
  }, [waiting]);

  if (!loaded) return null;
  const step = firstPayment ? payStep(memory, saidPaidAt) : "pay";
  const amount = options?.amount || price;
  const href = options ? planPayHref(options, email) : null;

  async function askForLink() {
    if (ask === "sending" || ask === "sent") return;
    setAsk("sending");
    setAsk((await send(askMessage)) ? "sent" : "failed");
  }

  async function sayPaid() {
    if (paid === "sending") return;
    setPaid("sending");
    const sent = await send(activationRequestMessage());
    setPaid(sent ? "sent" : "failed");
    if (sent) remember(payMemoryKey(clientId), { ...memory, said: true });
  }

  // Only after a look at the messages: the one that is taken back is remembered, so a later "I have paid" counts again.
  async function payAgain() {
    setAgain("working");
    const said = await lastSaidPaid(clientId);
    if (said === undefined) return setAgain("failed");
    setSaidPaidAt(said);
    remember(payMemoryKey(clientId), { opened: false, said: false, dismissed: said ?? "" });
    setPaid("idle");
    setAgain("idle");
  }

  const paidButton = firstPayment ? <span className="client-control-row" data-testid="activation-request"><button className="icon-btn" type="button" disabled={paid === "sending"} onClick={() => void sayPaid()}>{paid === "sending" ? "Sending..." : "I have paid: switch my plan on"}</button>{paid === "failed" ? <small role="alert">That did not send. Nothing was sent. Please try again.</small> : null}</span> : null;
  const againButton = <button className="icon-btn" data-testid="plan-pay-again" disabled={again === "working"} onClick={() => void payAgain()} type="button">I did not finish paying</button>;
  const againFailed = again === "failed" ? <p className="auth-error" role="alert">We could not check your messages just now. Please try again.</p> : null;

  if (step === "checking") return (
    <div className="notice-card plan-pay-card" data-testid="plan-pay-checking">
      <strong>We are checking your payment</strong>
      <p role="status">You told us you have paid, so there is nothing more to pay right now. {options?.byItself ? "Most plans switch on by themselves within a few minutes. If yours does not, a person checks it and replies in your messages." : "A person checks it, switches your plan on and replies in your messages."}</p>
      <div className="client-control-row">{againButton}</div>
      {againFailed}
    </div>
  );
  if (options?.due === false) return options.byItself ? null : paidButton;

  return (
    <div className="notice-card plan-pay-card" data-testid="plan-pay-card">
      <strong>{amount > 0 ? `${formatUsd(amount)} a month` : "Your plan's price is agreed with you"}{options?.planName ? ` for ${options.planName}` : ""}</strong>
      <p>{amount > 0 ? "Plus sales tax where it applies. " : ""}{firstPayment ? options?.byItself && href ? "Your first month is paid up front. Your plan then switches on by itself, usually within a few minutes." : "Your first month is paid up front, and a person switches your plan on when it arrives." : "A person checks every payment and updates your account when it arrives."} You find your receipt on the <a href="/client/billing">Billing page</a>.</p>
      {options?.payNote ? <p className="plan-pay-note">{options.payNote}</p> : null}
      {href && step === "opened" ? <p data-testid="plan-pay-opened" role="status"><strong>Did your payment go through?</strong> We opened the payment page for you. {options?.byItself ? "If you paid there, you are done: your plan switches on by itself, usually within a few minutes. Do not pay a second time. If it is still not on later, press \"I have paid\"." : "If you paid there, do not pay a second time: press \"I have paid\"."}</p> : null}
      {href && step === "unknown" ? <p data-testid="plan-pay-unknown" role="status">We could not check if you already told us about a payment. Please load this page again before you pay.</p> : null}
      <div className="client-control-row">
        {!href
          ? <button className="wide-btn" data-testid="plan-pay-ask" disabled={ask === "sending" || ask === "sent"} onClick={() => void askForLink()} type="button">{ask === "sent" ? "Asked. We reply in your messages." : ask === "sending" ? "Sending..." : "Ask for a payment link"}</button>
          : step === "pay"
            ? <a className="wide-btn" data-testid="plan-pay-link" href={href} onAuxClick={() => remember(payMemoryKey(clientId), { ...memory, opened: true })} onClick={() => remember(payMemoryKey(clientId), { ...memory, opened: true })} rel="noopener noreferrer" target="_blank"><CreditCard size={16} aria-hidden="true" /> Pay for my plan</a>
            : null}
        {paidButton}
        {href && step === "opened" ? againButton : null}
      </div>
      {ask === "failed" ? <p className="auth-error" role="alert">That did not send. Please try again.</p> : null}
      {againFailed}
    </div>
  );
}
