import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { ArrowLeft, CreditCard, Lock, ShoppingCart, Store } from "lucide-react";
import { cartCount, formatMoney, productImages, type CartLine, type CheckoutForm } from "../../lib/storeCatalog";
import { timeLabel, type SiteTicket } from "../../lib/siteTicket";
import { TicketTimes } from "./TicketTimes";
import { addressLimits, type AddressParts, type CheckoutProblem, type CheckoutProblems } from "../../lib/storeCheckout";
import type { DeliveryMethod } from "../../lib/storeShipping";

type BoxProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange"> & { id: string; label: string; optional?: boolean; problem?: string; onValue: (value: string) => void };
function Box({ id, label, optional = false, problem, onValue, ...input }: BoxProps) {
  return <label className="store-box" htmlFor={id}>
    <span>{label}{optional ? <em className="optional-tag"> (optional)</em> : null}</span>
    <input {...input} className="auth-input" id={id} aria-required={optional ? undefined : true} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined} onChange={(event) => onValue(event.target.value)} />
    {problem ? <small className="store-field-error" id={`${id}-problem`}>{problem}</small> : null}
  </label>;
}

// The checkout page: who and where on the left, the order on the right (folded on a phone), and ONE button that pays. Optional things stay folded away.
export function StoreCheckout(props: {
  storeName: string; currency: string; cart: CartLine[]; subtotal: number;
  shipping: { on: boolean; fee: number; hint: string; pickupAllowed: boolean; pickupNote: string; delivery: DeliveryMethod };
  form: CheckoutForm; place: AddressParts; typingAddress: boolean; addressNeeded: boolean; note: string;
  problems: CheckoutProblems; error: ReactNode; notice: ReactNode;
  way: "card" | "test-card" | "link" | "email"; otherWays: string; busy: boolean; waiting: boolean;
  signedIn: boolean; saveToAccount: boolean;
  onField: (key: "name" | "email" | "phone", value: string) => void; onPlace: (key: keyof AddressParts, value: string) => void; onNote: (value: string) => void;
  onDelivery: (value: DeliveryMethod) => void; onChangeAddress: () => void; onSaveToAccount: (value: boolean) => void;
  ticket?: { value: SiteTicket; waiting: boolean; onKeepAt: (id: string) => void; onRemove: (id: string) => void }; // only on a website with a booking page
  onSubmit: () => void; onOtherWay: () => void; onBack: () => void; onEditCart: () => void;
}) {
  const { cart, currency, shipping, form, place, problems, way, busy } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const [summaryOpen, setSummaryOpen] = useState(() => window.matchMedia?.("(min-width: 900px)").matches ?? true);
  const [extrasOpen] = useState(() => Boolean(form.phone || props.note)); // open by itself only when something is already in it
  const total = props.subtotal + shipping.fee;
  const times = props.ticket?.value.times ?? [];
  const waiting = Boolean(props.ticket?.waiting);
  const onlyTimes = cart.length === 0 && times.length > 0; // nothing to pay: one button that sends the request
  const card = !onlyTimes && (way === "card" || way === "test-card");
  const count = cartCount(cart) + times.length;
  const placeBox = (key: keyof AddressParts, label: string, autoComplete: string, extra: Partial<BoxProps> = {}) =>
    <Box id={`field-${key}`} label={label} autoComplete={`shipping ${autoComplete}`} maxLength={addressLimits[key]} value={place[key]} problem={problems[key as CheckoutProblem]} onValue={(value) => props.onPlace(key, value)} {...extra} />;

  return <section className="store-checkout" aria-labelledby="checkout-title" data-testid="store-checkout">
    <button className="store-quiet store-back" type="button" onClick={props.onBack}><ArrowLeft size={16} /> Back to the shop</button>
    <h2 id="checkout-title" ref={heading} tabIndex={-1}>Checkout</h2>
    {props.notice}
    {cart.length === 0 && !onlyTimes ? <div className="store-checkout-empty"><ShoppingCart size={30} aria-hidden="true" /><p>{props.ticket ? "Your ticket is empty." : "Your cart is empty."}</p><button className="wide-btn" type="button" onClick={props.onBack}>Find something you like</button></div> : <div className="store-checkout-grid">
      <div className="store-summary" role="group" aria-label={props.ticket ? "Your ticket" : "Your order"}>
        <details open={summaryOpen} onToggle={(event) => setSummaryOpen(event.currentTarget.open)}>
          <summary><span>{props.ticket ? "Your ticket" : "Your order"} ({count} {count === 1 ? "item" : "items"})</span><strong>{onlyTimes ? "" : formatMoney(total, currency)}</strong></summary>
          {props.ticket ? <TicketTimes times={times} waitAt={waiting ? props.ticket.value.waitAt : ""} waiting="Your order waits for you here." onRemove={props.ticket.onRemove} /> : null}
          <ul>{cart.map((item) => {
            const photo = productImages(item.product)[0];
            return <li key={item.variant.id}>
              {photo ? <img src={photo} alt="" /> : <span className="store-line-empty" aria-hidden="true"><Store size={18} /></span>}
              <div><strong>{item.product.name}</strong><p className="subtle">{item.variant.title !== "Default" ? `${item.variant.title} · ` : ""}Quantity {item.quantity}</p></div>
              <strong>{formatMoney(item.variant.price * item.quantity, currency)}</strong>
            </li>;
          })}</ul>
          <button className="store-quiet" type="button" onClick={props.onEditCart}>{props.ticket ? "Edit ticket" : "Edit cart"}</button>
          {onlyTimes ? <p className="subtle">Nothing is charged. The business confirms the time with you.</p> : <div data-testid="store-shipping-lines">
            {shipping.on ? <>
              <p className="store-total-row"><span>Subtotal</span><span>{formatMoney(props.subtotal, currency)}</span></p>
              <p className="store-total-row"><span>{shipping.delivery === "pickup" ? "Pickup" : "Shipping"}</span><span>{shipping.fee > 0 ? formatMoney(shipping.fee, currency) : "Free"}</span></p>
              {shipping.hint ? <p className="subtle">{shipping.hint}</p> : null}
            </> : null}
            <p className="store-total-row store-total-final"><span>Total</span><strong>{formatMoney(total, currency)}</strong></p>
          </div>}
        </details>
      </div>

      <form className="store-checkout-form" noValidate onSubmit={(event) => { event.preventDefault(); props.onSubmit(); }}>
        <fieldset>
          <legend>Contact</legend>
          <Box id="field-email" label="Email" type="email" autoComplete="email" maxLength={254} value={form.email} problem={problems.email} onValue={(value) => props.onField("email", value)} />
          <Box id="field-name" label="Full name" autoComplete="name" maxLength={160} value={form.name} problem={problems.name} onValue={(value) => props.onField("name", value)} />
        </fieldset>

        {shipping.pickupAllowed ? <fieldset className="store-delivery-choice" data-testid="store-delivery-choice">
          <legend>How do you want to get it?</legend>
          <label><input type="radio" name="delivery" checked={shipping.delivery === "ship"} onChange={() => props.onDelivery("ship")} /> <span>Ship it to me</span></label>
          <label><input type="radio" name="delivery" checked={shipping.delivery === "pickup" && !waiting} onChange={() => { props.ticket?.onKeepAt(""); props.onDelivery("pickup"); }} /> <span>I will pick it up (free)</span></label>
          {times.map((time) => <label key={time.id}><input type="radio" name="delivery" checked={waiting && props.ticket?.value.waitAt === time.id} onChange={() => { props.ticket?.onKeepAt(time.id); props.onDelivery("pickup"); }} /> <span>Keep it for me at {timeLabel(time)} (free)</span></label>)}
          {shipping.delivery === "pickup" && !waiting && shipping.pickupNote ? <p className="subtle">{shipping.pickupNote}</p> : null}
        </fieldset> : null}

        {props.addressNeeded ? <fieldset data-testid="store-address">
          <legend>Ship to</legend>
          {props.typingAddress ? <>
            {placeBox("street", "Street address", "address-line1")}
            {placeBox("apt", "Apartment or unit", "address-line2", { optional: true })}
            <div className="store-box-row">
              {placeBox("city", "City", "address-level2")}
              {placeBox("region", "State", "address-level1")}
              {placeBox("zip", "ZIP code", "postal-code")}
            </div>
          </> : <div className="store-saved-address"><p>{form.address}</p><button className="store-quiet" type="button" onClick={props.onChangeAddress}>Use another address</button></div>}
        </fieldset> : null}

        <details className="store-extras" open={extrasOpen}>
          <summary>Add a phone number or a note</summary>
          <Box id="field-phone" label="Phone" optional type="tel" autoComplete="tel" maxLength={80} value={form.phone} onValue={(value) => props.onField("phone", value)} />
          <label className="store-box" htmlFor="field-note"><span>Order note<em className="optional-tag"> (optional)</em></span><textarea className="auth-input" id="field-note" rows={3} maxLength={2000} value={props.note} onChange={(event) => props.onNote(event.target.value)} /></label>
        </details>
        {props.signedIn ? <label className="store-check"><input type="checkbox" checked={props.saveToAccount} onChange={(event) => props.onSaveToAccount(event.target.checked)} /><span>Save these details to my account for next time</span></label> : null}

        {props.error}
        <button className="wide-btn store-pay" disabled={busy || props.waiting} type="submit">{onlyTimes ? busy ? "Sending..." : "Send my request" : way === "email" ? "Email my order" : card ? <><CreditCard size={20} aria-hidden="true" /> {busy ? "Opening the card page..." : `Pay ${formatMoney(total, currency)} by card`}</> : busy ? "Creating order..." : `Place order · ${formatMoney(total, currency)}`}</button>
        <div className="store-card-note" data-testid={card ? "store-card-note" : undefined}>
          {onlyTimes ? <p className="subtle">This is a request, not a confirmed appointment. Your name and contact details go to {props.storeName} so they can reply.</p> : null}
          {times.length > 0 && !onlyTimes ? <p className="subtle">Your {times.length === 1 ? "time is" : "times are"} asked for as soon as you press the button. {props.storeName} still has to confirm, and you only pay for the products.</p> : null}
          {card && way === "test-card" ? <p className="notice-card"><strong>Test mode.</strong> No real money moves and real cards are refused.</p> : null}
          {card ? <p className="subtle"><Lock size={14} aria-hidden="true" /> Next you pay on Stripe's secure page with a card, Apple Pay or Google Pay. The money goes straight to {props.storeName}. This page never sees your card.</p> : null}
          {!onlyTimes && way === "link" ? <p className="subtle">{props.otherWays ? `You pay with ${props.otherWays} on the next screen.` : "The next screen shows how to pay."}</p> : null}
          {!onlyTimes && way === "email" ? <p className="subtle">The shop confirms prices and availability when it replies.</p> : null}
          {card && props.otherWays ? <button className="store-quiet" type="button" disabled={busy || props.waiting} onClick={props.onOtherWay}>Use {props.otherWays} instead</button> : null}
        </div>
      </form>
    </div>}
  </section>;
}
