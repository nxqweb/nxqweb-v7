import { useEffect, useId, useRef, type ReactNode } from "react";
import { Minus, Plus, ShoppingCart, Store, Trash2, X } from "lucide-react";
import { siteBookingPage } from "../../lib/sitePlace";
import { cartCount, cartTotal, formatMoney, productImages, stockLabel, variantStock, type CartLine } from "../../lib/storeCatalog";

// The cart, sliding in from the side as soon as something is added. A native <dialog>, like the product view, so Escape, the focus trap and the backdrop come for free.
export function StoreCartDrawer({ cart, currency, message, shippingNote, checkoutLabel, times, timeCount = 0, onQuantity, onCheckout, onClose }: {
  cart: CartLine[]; currency: string; message: string; shippingNote: string; checkoutLabel: string;
  times?: ReactNode; timeCount?: number; // on a website with a booking page the cart is a ticket that also holds times
  onQuantity: (variantId: string, delta: number) => void; onCheckout: () => void; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // No cleanup that closes it, for the same reason as in StoreProductDialog.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const close = () => ref.current?.close();
  const count = cartCount(cart);

  return (
    <dialog ref={ref} className="store-drawer" id="store-cart" aria-labelledby={titleId} data-testid="store-drawer" onClose={onClose} onClick={(event) => { if (event.target === ref.current) close(); }}>
      <div className="store-drawer-card">
        <header className="store-drawer-top">
          <h2 id={titleId}>{times === undefined ? "Your cart" : "Your ticket"}{count + timeCount > 0 ? ` (${count + timeCount})` : ""}</h2>
          <button type="button" className="icon-btn store-round-btn" onClick={close} aria-label={times === undefined ? "Close the cart" : "Close the ticket"}><X size={18} /></button>
        </header>
        <p className="store-drawer-note" role="status">{message}</p>
        <div className="store-drawer-lines">
          {times}
          {cart.length === 0 ? timeCount > 0 ? null : <div className="store-drawer-empty"><ShoppingCart size={30} aria-hidden="true" /><p>{times === undefined ? "Your cart is empty." : "Your ticket is empty."}</p></div> : cart.map((item) => {
            const max = variantStock(item.variant).max;
            const photo = productImages(item.product)[0];
            return <article className="store-cart-line" key={item.variant.id}>
              {photo ? <img src={photo} alt="" /> : <span className="store-line-empty" aria-hidden="true"><Store size={22} /></span>}
              <div>
                <div className="store-line-top"><strong>{item.product.name}</strong><strong>{formatMoney(item.variant.price * item.quantity, currency)}</strong></div>
                {item.variant.title !== "Default" ? <p className="subtle">{item.variant.title}</p> : null}
                {stockLabel(item.variant).startsWith("Only") ? <p className="store-line-note">{stockLabel(item.variant)}</p> : null}
                <div className="store-qty-row">
                  <button className="icon-btn store-round-btn" onClick={() => onQuantity(item.variant.id, -1)} type="button" aria-label={`Fewer ${item.product.name}`}><Minus size={15} /></button>
                  <span className="store-qty"><span className="sr-only">Quantity </span>{item.quantity}</span>
                  <button className="icon-btn store-round-btn" onClick={() => onQuantity(item.variant.id, 1)} type="button" aria-label={`More ${item.product.name}`} disabled={item.quantity >= max}><Plus size={15} /></button>
                  <button className="store-quiet store-remove" onClick={() => onQuantity(item.variant.id, -item.quantity)} type="button" aria-label={`Remove ${item.product.name} from the cart`}><Trash2 size={15} /> Remove</button>
                </div>
              </div>
            </article>;
          })}
        </div>
        <footer className="store-drawer-foot">
          {cart.length > 0 ? <>
            <p className="store-total-row"><span>Subtotal</span><strong>{formatMoney(cartTotal(cart), currency)}</strong></p>
            {shippingNote ? <p className="subtle">{shippingNote}</p> : null}
          </> : null}
          {cart.length + timeCount > 0 ? <button className="wide-btn" type="button" onClick={() => { close(); onCheckout(); }}>{checkoutLabel}</button> : null}
          {times === undefined ? null : <a className="store-quiet" href={siteBookingPage}>Add a time</a>}
          <button className={cart.length + timeCount > 0 ? "store-quiet" : "wide-btn"} type="button" onClick={close}>Keep shopping</button>
        </footer>
      </div>
    </dialog>
  );
}
