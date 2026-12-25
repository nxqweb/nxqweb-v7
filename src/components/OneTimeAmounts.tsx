import { useEffect, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { formatUsd } from "../lib/format";
import { oneTimeFromRows, type OneTimeAmount } from "../lib/paymentDates";

// One-time amounts a client still owes for an approved plan change. Shows nothing when there are none, or until migration draft 69 is applied.
export function OneTimeAmounts({ onAskForLink }: { onAskForLink: () => Promise<boolean> }) {
  const [items, setItems] = useState<OneTimeAmount[]>([]);
  const [ask, setAsk] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  useEffect(() => {
    let live = true;
    (async () => {
      const result = supabase ? await supabase.rpc("current_client_next_payment") : null;
      if (live && result && !result.error) setItems(oneTimeFromRows((result.data as { one_time?: unknown } | null)?.one_time));
    })();
    return () => { live = false; };
  }, []);

  if (items.length === 0) return null;
  async function askHow() {
    if (ask === "sending" || ask === "sent") return;
    setAsk("sending");
    setAsk((await onAskForLink()) ? "sent" : "failed");
  }
  return (
    <div className="notice-card" data-testid="one-time-amounts">
      {items.map((item) => <p key={item.id}><strong>{formatUsd(item.amount)} once</strong> for your change to the {item.planName || "new"} plan, plus sales tax where it applies.</p>)}
      <button className="icon-btn" disabled={ask === "sending" || ask === "sent"} onClick={() => void askHow()} type="button">{ask === "sent" ? "Asked. We reply in your messages." : ask === "sending" ? "Sending..." : "Ask how to pay this"}</button>
      {ask === "failed" ? <p className="auth-error" role="alert">That did not send. Please try again.</p> : null}
    </div>
  );
}
