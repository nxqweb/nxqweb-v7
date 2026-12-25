import { useEffect, useRef, useState } from "react";
import { CircleCheck, Store } from "lucide-react";
import { siteBookingPage } from "../../lib/sitePlace";
import { TicketTimes } from "./TicketTimes";
import type { TicketTime } from "../../lib/siteTicket";
import { formatMoney, productImages, type CartLine } from "../../lib/storeCatalog";

// What was in the cart when the payment was confirmed, read from this browser. The money always comes from the server's answer.
export type Bought = { name: string; lines: CartLine[]; address: string; pickup: boolean; waitAt?: string };

// The page after a card payment is confirmed: paid, what was bought, and what happens next.
export function StoreThankYou({ paid, bought, storeName, pickupNote, times = [], onKeepShopping }: {
  paid: { orderNumber: string; total: number; currency: string; test: boolean }; bought: Bought | null; storeName: string; pickupNote: string; times?: TicketTime[]; onKeepShopping: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(paid.orderNumber); setCopied(true); window.setTimeout(() => setCopied(false), 2500); } catch { /* the number is on screen */ }
  }
  return <section className="store-thanks" role="status" data-testid="card-paid">
    <CircleCheck className="store-thanks-mark" size={64} strokeWidth={1.5} aria-hidden="true" />
    <h2 ref={heading} tabIndex={-1}>Thank you{bought?.name ? `, ${bought.name}` : ""}! Your order is paid.</h2>
    <p>{storeName} has your order and will get it ready.</p>
    <dl className="store-thanks-facts">
      <div><dt>Order number</dt><dd>{paid.orderNumber} <button className="store-quiet" type="button" onClick={() => void copy()}>{copied ? "Copied" : "Copy"}</button></dd></div>
      <div><dt>Paid</dt><dd>{formatMoney(paid.total, paid.currency)}</dd></div>
      {bought?.pickup && times.some((time) => time.id === bought.waitAt) ? null : bought?.pickup ? <div><dt>Pickup</dt><dd>{pickupNote || "The shop will tell you when and where."}</dd></div> : bought?.address ? <div><dt>Shipping to</dt><dd>{bought.address}</dd></div> : null}
    </dl>
    {times.length > 0 ? <>
      <TicketTimes times={times} waitAt={bought?.pickup ? bought.waitAt : ""} waiting="Your order waits for you here." />
      <p className="subtle">If the time does not work out, {storeName} will sort out your order with you. No confirmation email is sent for the time yet, so keep its code. <a href={siteBookingPage}>Check or cancel it on the booking page.</a></p>
    </> : null}
    {bought && bought.lines.length > 0 ? <ul className="store-thanks-lines" aria-label="What you ordered">{bought.lines.map((item) => {
      const photo = productImages(item.product)[0];
      return <li key={item.variant.id}>
        {photo ? <img src={photo} alt="" /> : <span className="store-line-empty" aria-hidden="true"><Store size={22} /></span>}
        <div><strong>{item.product.name}</strong><p className="subtle">{item.variant.title !== "Default" ? `${item.variant.title} · ` : ""}Quantity {item.quantity}</p></div>
      </li>;
    })}</ul> : null}
    <p className="subtle">{paid.test ? "This was a test. No real money moved." : "Your card receipt is on its way to your email. Keep your order number in case you contact the shop."}</p>
    <button className="wide-btn" type="button" onClick={onKeepShopping}>Keep shopping</button>
  </section>;
}
