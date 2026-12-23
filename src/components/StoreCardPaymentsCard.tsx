import { useEffect, useRef, useState } from "react";
import { CircleCheck, CreditCard, ExternalLink, ToggleLeft, ToggleRight } from "lucide-react";
import { askCardAccount, cardAccountError, type CardAccount } from "../lib/storeCardAccount";

const words: Record<CardAccount["status"], { title: string; text: string; button: string }> = {
  none: { title: "Take card payments", text: "Customers pay by card, Apple Pay or Google Pay on your store, and the money goes straight into your own Stripe account. Orders mark themselves paid.", button: "Connect Stripe" },
  onboarding: { title: "Almost there", text: "Stripe still needs a few details, or is checking the ones you gave. Card payments start as soon as Stripe says yes.", button: "Continue on Stripe" },
  restricted: { title: "Finish your Stripe details", text: "Stripe needs a few more details before this account can take cards. That is normal when the sign-up is not finished yet. Open Stripe to see what is missing. Until then customers cannot pay by card.", button: "Open Stripe" },
  disconnected: { title: "Stripe was disconnected", text: "Your store can no longer take cards. Connect Stripe again to turn them back on.", button: "Connect Stripe" },
  ready: { title: "Card payments are ready", text: "Customers can pay by card on your store. The money goes straight into your own Stripe account, and orders mark themselves paid.", button: "" },
};

// "Take card payments" on the Live storefront page. The client types business and bank details only on Stripe's own page, never here.
export function StoreCardPaymentsCard({ account, cardOnly, storeOpen, onOpenStore, onChanged }: { account: CardAccount; cardOnly: boolean; storeOpen: boolean; onOpenStore: () => Promise<void>; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [closedNow, setClosedNow] = useState(false); // cards are on again, but turning them off had closed the store
  const checked = useRef(false);
  const changed = useRef(onChanged);
  useEffect(() => { changed.current = onChanged; });

  // Coming back from Stripe proves nothing by itself, so Stripe is asked how the account really stands.
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    const params = new URLSearchParams(window.location.search);
    const back = params.has("stripe");
    if (back) { params.delete("stripe"); const rest = params.toString(); window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`); }
    if (!back && account.status !== "onboarding" && account.status !== "restricted") return;
    void (async () => {
      setBusy("check");
      const answer = await askCardAccount({ action: "refresh" });
      if (answer.ok && answer.account.status !== account.status) await changed.current();
      setBusy("");
    })();
  }, [account.status]);

  async function connect() {
    setBusy("connect"); setError("");
    const answer = await askCardAccount({ action: "connect" });
    if (answer.ok && answer.url) { window.location.assign(answer.url); return; }
    setError(cardAccountError(answer.ok ? "broken" : answer.reason));
    setBusy("");
  }
  async function turn(on: boolean) {
    if (!on && !window.confirm(cardOnly ? "Turn card payments off? Card is the only way to pay you, so your store will close too. To sell again you turn cards back on and open the store." : "Turn card payments off? Customers will see your payment link instead.")) return;
    setBusy("switch"); setError("");
    const answer = await askCardAccount({ action: "switch", on });
    if (answer.ok) { setClosedNow(on && !storeOpen); await onChanged(); } else setError(cardAccountError(answer.reason));
    setBusy("");
  }

  const say = words[account.status];
  const ready = account.status === "ready";
  return (
    <section className="panel panel-wide" data-testid="store-card-payments" data-status={account.status}>
      <div className="panel-title panel-title-row">
        <div className="panel-title">{ready ? <CircleCheck size={20} /> : <CreditCard size={20} />}<div><h2>{say.title}{ready && !account.live ? " (test mode)" : ""}</h2><p className="subtle">{say.text}</p></div></div>
        {ready ? <button className="icon-btn" type="button" aria-pressed={account.on} disabled={Boolean(busy)} onClick={() => void turn(!account.on)}>{account.on ? <ToggleRight size={18} /> : <ToggleLeft size={18} />} {busy === "switch" ? "Saving..." : account.on ? "On (tap to turn off)" : "Off (tap to turn on)"}</button> : null}
      </div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {busy === "check" ? <p className="subtle" role="status">Checking with Stripe...</p> : null}
      {ready && account.on && closedNow && !storeOpen ? <div className="notice-card" role="status" data-testid="store-still-closed"><p><strong>Card payments are on, but your store is still closed.</strong> Customers cannot see it yet.</p><button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={() => void onOpenStore()}>Open storefront</button></div> : null}
      {ready && !account.live ? <p className="subtle">Test mode: no real money moves, and orders are marked as tests.</p> : null}
      {say.button ? <button className="wide-btn" type="button" disabled={Boolean(busy)} onClick={() => void connect()}><ExternalLink size={16} /> {busy === "connect" ? "Opening Stripe..." : say.button}</button> : null}
      {account.status === "none" ? <p className="subtle">Stripe asks for your business and bank details on its own page. We never see them. Already use Stripe? Sign in there with the same email. Stripe takes its own card fee from each payment.</p> : null}
    </section>
  );
}
