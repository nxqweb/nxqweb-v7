import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabaseClient";
import { newCheckoutKey } from "./storeCatalog";
import { finishedOnStripe, pendingCardKey, readCardAnswer, restorePendingCard, serializePendingCard, withoutCardParam, type CardAnswer } from "./storeCard";

type Paid = Extract<CardAnswer, { kind: "paid" }>;
type Basket = { items: { variant_id: string; quantity: number }[]; customer: Record<string, unknown> };

// Asks the store-card-checkout function. A refusal carries its own reason; anything unreadable becomes one calm "try again".
async function askCard(body: Record<string, unknown>): Promise<CardAnswer> {
  if (!supabase) return readCardAnswer(null);
  try {
    const result = await supabase.functions.invoke("store-card-checkout", { body });
    if (!result.error) return readCardAnswer(result.data);
    const response = (result.error as { context?: unknown }).context;
    return readCardAnswer(response instanceof Response ? await response.clone().json().catch(() => ({ retry: true })) : { retry: true });
  } catch { return readCardAnswer({ retry: true }); }
}

// Card checkout for one store: send the shopper to Stripe's page, and when they come back (paid, by the back link or by the back button) find out what happened.
export function useStoreCard(slug: string, onBack: () => void) {
  const [paid, setPaid] = useState<Paid | null>(null);
  const [checking, setChecking] = useState(false);
  const [waiting, setWaiting] = useState(false); // Stripe says finished, but the payment is not confirmed yet
  const [left, setLeft] = useState(""); // back without paying: what to tell the shopper
  const keyRef = useRef("");
  const running = useRef(false);
  const backRef = useRef(onBack);
  useEffect(() => { backRef.current = onBack; });

  const settle = useCallback(async () => {
    const back = finishedOnStripe(window.location.search);
    let known = null;
    try { known = restorePendingCard(window.sessionStorage.getItem(pendingCardKey(slug)), Date.now()); } catch { /* private browsing */ }
    const session = (back.finished && back.session) || known?.session || "";
    const finished = back.finished || known?.finished === true;
    window.history.replaceState(null, "", `${window.location.pathname}${withoutCardParam(window.location.search)}${window.location.hash}`);
    if (!session || running.current) return;
    running.current = true;
    // Remembered as finished, so a reload or "Check again" can never treat a paid shopper as one who left.
    if (finished) try { window.sessionStorage.setItem(pendingCardKey(slug), serializePendingCard(session, Date.now(), true)); } catch { /* cosmetic */ }
    const forget = () => { try { window.sessionStorage.removeItem(pendingCardKey(slug)); } catch { /* nothing stored */ } };
    setChecking(true);
    setWaiting(false);
    setLeft("");
    let answer = await askCard({ action: finished ? "check" : "leave", store: slug, session_id: session });
    // Stripe can need a moment to confirm. Ask a few times before telling the shopper to wait.
    for (let round = 0; finished && round < 3 && (answer.kind === "open" || answer.kind === "error"); round += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, 1500 * (round + 1)));
      answer = await askCard({ action: "check", store: slug, session_id: session });
    }
    setChecking(false);
    running.current = false;
    if (answer.kind === "paid") { forget(); keyRef.current = ""; setPaid(answer); return; }
    if (answer.kind === "closed") { forget(); keyRef.current = ""; setLeft(finished ? "That card payment did not go through. Your card was not charged and your cart is still here." : "You left the card page. Your card was not charged and your cart is still here."); return; }
    if (finished) setWaiting(true); // unclear: never say "not charged" after Stripe said the shopper finished
  }, [slug]);

  useEffect(() => {
    void settle();
    // The browser's back button can bring this page back exactly as it was left, still saying "Opening...".
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) { backRef.current(); void settle(); } };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [settle]);

  // Returns null when the browser is on its way to Stripe, otherwise what went wrong.
  const pay = useCallback(async (basket: Basket): Promise<Extract<CardAnswer, { kind: "error" }> | null> => {
    for (let round = 0; round < 2; round += 1) {
      if (!keyRef.current) keyRef.current = newCheckoutKey();
      const answer = await askCard({ action: "start", store: slug, items: basket.items, customer: { ...basket.customer, idempotency_key: keyRef.current } });
      if (answer.kind === "pay") {
        try { window.sessionStorage.setItem(pendingCardKey(slug), serializePendingCard(answer.sessionId, Date.now())); } catch { /* the order still gets paid; only the thank-you page is lost */ }
        window.location.assign(answer.url);
        return null;
      }
      if (answer.kind === "error") return answer;
      keyRef.current = ""; // that checkout was already over: one fresh try
    }
    return readCardAnswer({ retry: true }) as Extract<CardAnswer, { kind: "error" }>;
  }, [slug]);
  // A changed cart or changed details is a new checkout.
  const reset = useCallback(() => { keyRef.current = ""; }, []);

  return { paid, checking, waiting, left, pay, reset, checkAgain: settle };
}
