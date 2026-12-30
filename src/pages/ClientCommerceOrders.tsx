import { useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, ChevronDown, Copy, Mail, PackageCheck, Printer, Plus, RefreshCcw, ShoppingBag } from "lucide-react";
import { CommerceNav } from "../components/CommerceNav";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { formatMoneyIn as formatMoney } from "../lib/format";
import { deliveryBadge, deliveryById, deliveryColumns, hasDeliveryDetails, holdMessage, wasAutoCancelled, type OrderDelivery } from "../lib/orderDelivery";
import { orderSteps, orderUpdateError, owesMoneyBack } from "../lib/orderSteps";
import { canConfirmByHand, canConfirmLate, lateConfirmError } from "../lib/orderDelivery"; // the late-payment button (draft migration 09)
import { OrderRefund } from "../components/OrderRefund";
import { cardOrderNote } from "../lib/storeCard";
import { customerEmail } from "../lib/orderCustomerEmail";
import { PackingSlip } from "../components/PackingSlip";
import { PlacePick } from "../components/PlacePick";
import { isMainLogin, mayChange } from "../lib/staffAccess";
import { packingSlip, type PackingSlipData } from "../lib/packingSlip";
import { mostOrders, orderStep, readOrders, showWords, type OrdersPage, type OrdersShown } from "../lib/orderPages";
import "../styles/list-finder.css";
import { whyNot } from "../lib/whyNot";

type OrderItem = {
  id: string;
  product_name: string;
  variant_title: string | null;
  sku: string | null;
  quantity: number;
  unit_price: number;
  line_total: number;
};

type OrderEvent = {
  id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  created_at: string;
};

type CommerceOrder = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string | null;
  currency: string;
  subtotal: number;
  total: number;
  payment_status: string;
  fulfillment_status: string;
  tracking_number: string | null;
  fulfillment_note: string | null;
  is_test: boolean;
  location_id?: string | null; // draft 90
  placed_at: string;
  updated_at: string;
  items: OrderItem[];
  events: OrderEvent[];
};

const statusOptions = [
  ["new", "New"],
  ["processing", "Processing"],
  ["ready_for_pickup", "Ready for pickup"],
  ["shipped", "Shipped"],
  ["delivered", "Delivered"],
  ["cancelled", "Cancelled"],
  ["refunded", "Refunded"],
] as const;

function humanize(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function summaryValue(value: number | undefined, verified: boolean) {
  return verified && typeof value === "number" ? String(value) : "—";
}

export function ClientCommerceOrders() {
  const [data, setData] = useState<OrdersPage<CommerceOrder> | null>(null);
  // Which orders are asked for. A store can have thousands, so they come in steps.
  const [show, setShow] = useState<OrdersShown>("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(orderStep);
  const asked = useRef(0);
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, { status: string; tracking: string; note: string }>>({});

  // Where each order goes (address, phone, the shopper's note, pickup). Read separately so a failure never blocks the orders list.
  const [delivery, setDelivery] = useState<Record<string, OrderDelivery>>({});
  const [copiedAddress, setCopiedAddress] = useState("");
  // Printing a packing slip: the slip is put in the page, the browser's print window opens, and afterwards the page is back to normal.
  const [printing, setPrinting] = useState<PackingSlipData | null>(null);
  useEffect(() => {
    if (!printing) return;
    const done = () => { document.body.classList.remove("printing-slip"); setPrinting(null); };
    document.body.classList.add("printing-slip");
    window.addEventListener("afterprint", done, { once: true });
    const timer = window.setTimeout(() => { try { window.print(); } catch { done(); } }, 50);
    return () => { window.clearTimeout(timer); window.removeEventListener("afterprint", done); document.body.classList.remove("printing-slip"); };
  }, [printing]);
  const [deliveryReadAt, setDeliveryReadAt] = useState(0); // the moment the hold times were read, so "held until" is judged against a fixed time

  // Loads when the page opens and when other orders are asked for; while somebody types, only the last words are asked.
  const typed = useRef("");
  useEffect(() => {
    const wait = typed.current === search ? 0 : 350;
    typed.current = search;
    const timer = window.setTimeout(() => { void loadOrders(); }, wait);
    return () => window.clearTimeout(timer);
  }, [show, search, limit]); // eslint-disable-line react-hooks/exhaustive-deps -- loadOrders reads what is asked for right now

  async function loadDelivery(ids: string[]) {
    if (!supabase) return;
    try {
      // In small groups, because the ids travel in the address.
      const groups = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
      const answers = await Promise.all(groups.map((group) => supabase!.from("commerce_orders").select(deliveryColumns).in("id", group)));
      const read = answers.flatMap((answer) => (answer.error ? [] : answer.data));
      if (read.length > 0) { setDelivery((now) => ({ ...now, ...deliveryById(read) })); setDeliveryReadAt(Date.now()); }
    } catch { /* the delivery block simply stays hidden */ }
  }

  async function copyAddress(orderId: string, address: string) {
    try { await navigator.clipboard.writeText(address); setCopiedAddress(orderId); window.setTimeout(() => setCopiedAddress(""), 2500); }
    catch { setError("Could not copy automatically. Please select the address and copy it."); }
  }

  const orders = useMemo(() => data?.orders || [], [data]);
  const narrowed = show !== "all" || search.trim() !== "";
  const summary = data?.summary || {};
  const sortedOrders = useMemo(() => [...orders].sort((a, b) => Date.parse(b.placed_at) - Date.parse(a.placed_at)), [orders]);

  const serverDrafts = useRef<Record<string, { status: string; tracking: string; note: string }>>({});
  async function loadOrders() {
    const turn = ++asked.current; // an older, slower answer never replaces a newer one
    setLoading(true);
    setError("");
    if (!isSupabaseConfigured || !supabase) {
      setData(null); setVerified(false);
      setError("Commerce orders are temporarily unavailable. No order changes were made.");
      setLoading(false);
      return;
    }
    const session = await supabase.auth.getSession();
    if (!session.data.session) { window.location.replace("/portal/login"); return; }
    const result = await readOrders<CommerceOrder>(supabase, { show, search, limit });
    if (turn !== asked.current) return;
    if (!result.page) {
      setData(null); setVerified(false);
      setError("Orders could not be loaded right now. Please try again shortly.");
    } else {
      const next = result.page;
      setData(next);
      setVerified(true);
      if (next.orders.length > 0) void loadDelivery(next.orders.map((order) => order.id));
      // What the server holds now, per order. An order whose draft the owner has changed since the last load keeps what they typed (a refresh or saving ANOTHER
      // order must never wipe a tracking number or note that is still being typed); untouched drafts follow the server.
      const fresh: Record<string, { status: string; tracking: string; note: string }> = {};
      for (const order of next.orders) {
        fresh[order.id] = { status: order.fulfillment_status, tracking: order.tracking_number || "", note: order.fulfillment_note || "" };
      }
      const previousServer = serverDrafts.current;
      serverDrafts.current = { ...previousServer, ...fresh };
      setDrafts((current) => {
        const merged = { ...current }; // what is typed into an order that a search hides right now stays too
        for (const [id, value] of Object.entries(fresh)) {
          const typed = current[id]; const before = previousServer[id];
          merged[id] = typed && before && (typed.status !== before.status || typed.tracking !== before.tracking || typed.note !== before.note) ? typed : value;
        }
        return merged;
      });
    }
    setLoading(false);
  }

  // The hold ran out and the order was cancelled automatically, but the money did arrive: confirm it afterwards (draft migration 09).
  async function confirmLatePayment(order: CommerceOrder) {
    if (!supabase || busy || order.payment_status === "paid") return;
    const confirmed = window.confirm(`Did the payment for ${order.order_number} arrive in your own account? This reopens the order, takes the items from your stock again and marks it paid.`);
    if (!confirmed) return;
    setBusy(`late-${order.id}`); setError(""); setMessage("");
    const result = await supabase.rpc("confirm_my_late_direct_payment", { order_uuid: order.id });
    if (result.error) setError(lateConfirmError(result.error.message));
    else {
      setMessage(`${order.order_number} is open again and marked paid. You can send it now.`);
      await loadOrders();
    }
    setBusy("");
  }

  async function createTestOrder() {
    if (!supabase || busy) return;
    setBusy("create"); setError(""); setMessage("");
    const result = await supabase.rpc("create_my_commerce_test_order");
    if (result.error) setError(/product variant/i.test(result.error.message) ? "Add a product first, then you can try a practice order." : /available unit/i.test(result.error.message) ? "Nothing in your store is in stock right now. Add stock to a product first." : "The practice order could not be created. Nothing was charged and no customer was contacted.");
    else {
      const payload = result.data as { order_number?: string } | null;
      setMessage(`${payload?.order_number || "Practice order"} created. Nothing was charged and no customer was contacted.`);
      await loadOrders();
    }
    setBusy("");
  }

  async function confirmPayment(order: CommerceOrder) {
    if (!supabase || busy || order.payment_status === "paid") return;
    const confirmed = window.confirm(`Confirm that payment for ${order.order_number} was received outside this screen? This records the order as paid and may update inventory.`);
    if (!confirmed) return;
    setBusy(`pay-${order.id}`); setError(""); setMessage("");
    const result = await supabase.rpc("confirm_my_direct_payment_order", { order_uuid: order.id });
    if (result.error) setError(whyNot(result.error, "Payment status could not be confirmed. The previous order and inventory state were left unchanged."));
    else {
      setMessage(`${order.order_number} marked paid after your confirmation. Inventory was updated from the recorded order items.`);
      await loadOrders();
    }
    setBusy("");
  }

  async function saveOrder(order: CommerceOrder) {
    if (!supabase || busy) return;
    const draft = drafts[order.id] || { status: order.fulfillment_status, tracking: "", note: "" };
    setBusy(order.id); setError(""); setMessage("");
    const result = await supabase.rpc("update_my_commerce_order", {
      order_uuid: order.id,
      next_fulfillment_status: draft.status,
      tracking_value: draft.tracking.trim() || null,
      fulfillment_note_value: draft.note.trim() || null,
    });
    if (result.error) setError(orderUpdateError(result.error.message));
    else {
      setMessage(`${order.order_number} updated and recorded in order history.`);
      await loadOrders();
    }
    setBusy("");
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <CommerceNav />
      <div className="panel-title panel-title-row">
        <div className="panel-title" data-tour="orders-head"><ShoppingBag size={22} /><div><h1>Commerce orders</h1><p className="subtle">See your orders, confirm payments when the money arrives, and update shipping.</p></div></div>
        <button className="icon-btn" disabled={loading || Boolean(busy)} onClick={loadOrders} type="button"><RefreshCcw size={16} /> Refresh</button>
      </div>

      {isMainLogin() ? <section className="panel panel-wide">
        <div className="panel-title"><PackageCheck size={20} /><div><h2>Client-managed orders</h2><p className="subtle">Routine order updates stay in your portal. Payment confirmation here only records money you have independently verified as received; this screen does not charge a customer.</p></div></div>
        <button className="wide-btn" disabled={Boolean(busy)} onClick={createTestOrder} type="button"><Plus size={16} /> {busy === "create" ? "Creating practice order..." : "Create practice order"}</button>
        <p className="subtle" style={{ textAlign: "center", marginTop: ".75rem" }}>Testing only: no payment, email, shipment, provider activation, or live checkout is triggered.</p>
      </section> : null}

      {error ? <div className="auth-error">{error}</div> : null}
      {message ? <div className="auth-success">{message}</div> : null}

      <section className="panel panel-wide"><div className="settings-grid">
        <article className="settings-card"><span>Total orders</span><strong>{summaryValue(summary.orders, verified)}</strong><p>All of your orders.</p></article>
        <article className="settings-card"><span>New</span><strong>{summaryValue(summary.new_orders, verified)}</strong><p>Orders waiting to be processed.</p></article>
        <article className="settings-card"><span>Open</span><strong>{summaryValue(summary.open_orders, verified)}</strong><p>Orders still being fulfilled.</p></article>
        <article className="settings-card"><span>Completed</span><strong>{summaryValue(summary.completed_orders, verified)}</strong><p>Orders marked delivered.</p></article>
      </div></section>

      {verified && ((summary.orders ?? 0) > 5 || narrowed) ? <div className="list-finder" role="search">
        <label className="auth-label"><span>Find an order</span><input autoComplete="off" className="auth-input" maxLength={80} onChange={(event) => { setSearch(event.target.value); setLimit(orderStep); }} placeholder="Name, email or order number" type="search" value={search} /></label>
        <label className="auth-label"><span>Show</span><select className="auth-input" onChange={(event) => { setShow(event.target.value as OrdersShown); setLimit(orderStep); }} value={show}>{(Object.keys(showWords) as OrdersShown[]).map((key) => <option key={key} value={key}>{showWords[key]}</option>)}</select></label>
        <p className="subtle" role="status">{loading ? "Looking..." : `${(data?.matching ?? 0).toLocaleString("en-US")} ${data?.matching === 1 ? "order" : "orders"}`}</p>
      </div> : null}
      {loading && !data ? <div className="empty-state">Loading orders...</div> : verified && sortedOrders.length === 0 ? (
        <div className="empty-state">{narrowed ? "No order fits. Try fewer letters, or show all orders." : isMainLogin() ? "No orders yet. Place a practice order from your store, or press Create practice order above." : "No orders yet."}</div>
      ) : verified ? sortedOrders.map((order) => {
        const draft = drafts[order.id] || { status: order.fulfillment_status, tracking: order.tracking_number || "", note: order.fulfillment_note || "" };
        const isOpen = Boolean(expanded[order.id]);
        const going = delivery[order.id];
        const badge = deliveryBadge(going);
        const steps = orderSteps(order, { card: Boolean(going?.card), byHand: Boolean(going?.byHand), maySeeMoney: mayChange("money") });
        const mail = order.is_test ? null : customerEmail({ email: order.customer_email, customerName: order.customer_name, orderNumber: order.order_number, status: order.fulfillment_status, paid: order.payment_status === "paid", tracking: order.tracking_number, pickup: going?.pickup });
        const hold = order.is_test ? "" : holdMessage(going, order.payment_status === "paid", deliveryReadAt, (at) => new Date(at).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }), wasAutoCancelled(order.events));
        return (
          <section className="panel panel-wide" key={order.id}>
            <div className="panel-title panel-title-row">
              <div><h2>{order.order_number} {order.is_test ? <span className="subtle">· Test</span> : null}</h2><p>{order.customer_name}{order.customer_email ? ` · ${order.customer_email}` : ""}</p></div>
              <div style={{ textAlign: "right" }}><strong>{formatMoney(order.total, order.currency)}</strong><p>{humanize(order.fulfillment_status)} · {humanize(order.payment_status)}{badge ? ` · ${badge}` : ""}</p></div>
            </div>
            {going?.card ? <p className="subtle" data-testid="order-card-note" style={{ marginBottom: ".75rem" }}>{cardOrderNote(going.card, formatMoney(going.card.refunded, order.currency))}</p> : null}
            <PlacePick about={order.order_number} id={order.id} place={order.location_id} what="order" />
            {owesMoneyBack(order, Boolean(going?.card)) ? <p className="subtle" data-testid="order-owes-money" style={{ marginBottom: ".75rem" }}>This order was paid and then cancelled. Send the money back the way it came, then open the order and set it to Refunded.</p> : null}
            {hold ? <p className="subtle" data-testid="order-hold" style={{ marginBottom: ".75rem" }}>{hold}</p> : null}
            {mayChange("money") ? <>
            {canConfirmByHand(order, going) ? <button className="wide-btn" disabled={Boolean(busy)} onClick={() => void confirmPayment(order)} type="button"><BadgeCheck size={16} /> {busy === `pay-${order.id}` ? "Confirming..." : "Confirm payment received"}</button> : null}
            {canConfirmLate(going, order.payment_status === "paid", order.is_test, wasAutoCancelled(order.events)) ? <button className="wide-btn" data-testid="confirm-late" disabled={Boolean(busy)} onClick={() => void confirmLatePayment(order)} type="button"><BadgeCheck size={16} /> {busy === `late-${order.id}` ? "Reopening..." : "The money arrived: reopen and mark paid"}</button> : null}
            </> : null}
            <button aria-expanded={isOpen} className="wide-btn" disabled={Boolean(busy)} onClick={() => setExpanded((current) => ({ ...current, [order.id]: !isOpen }))} type="button"><ChevronDown size={16} /> {isOpen ? "Hide order details" : "Open order details"}</button>
            {isOpen ? <div style={{ marginTop: "1rem" }}>
              <div className="settings-grid">
                <article className="settings-card"><span>Placed</span><strong>{new Date(order.placed_at).toLocaleString("en-US")}</strong></article>
                <article className="settings-card"><span>Payment</span><strong>{humanize(order.payment_status)}</strong></article>
              </div>
              {hasDeliveryDetails(going) ? <article className="settings-card" data-testid="order-delivery" style={{ marginTop: "1rem" }}>
                <span>{going.pickup ? "Pickup order" : "Send this order to"}</span>
                {going.pickup ? <strong>The customer will pick this up. No shipping needed.</strong> : null}
                {!going.pickup && going.address ? <><strong style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{going.address}</strong><button className="icon-btn" type="button" onClick={() => void copyAddress(order.id, going.address)}><Copy size={16} /> {copiedAddress === order.id ? "Copied" : "Copy address"}</button></> : null}
                {!going.pickup && !going.address ? <strong>No shipping address was given.</strong> : null}
                {going.phone ? <p>Phone: {going.phone}</p> : null}
                {going.shippingTotal > 0 ? <p>Shipping charged: {formatMoney(going.shippingTotal, order.currency)} (already in the total)</p> : null}
                {going.note ? <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>Customer's note: {going.note}</p> : null}
              </article> : null}
              {isMainLogin() && going?.card?.state === "paid" ? <OrderRefund orderId={order.id} orderNumber={order.order_number} currency={order.currency} total={Number(order.total)} refunded={going.card.refunded} sent={["shipped", "delivered"].includes(order.fulfillment_status)} onDone={async (words) => { await loadOrders(); setMessage(words); }} /> : null}
              {order.is_test ? null : <button className="icon-btn" data-testid="print-slip" type="button" style={{ marginTop: "1rem" }} onClick={() => setPrinting(packingSlip(order, going, (iso) => new Date(iso).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })))}><Printer size={16} /> Print packing slip</button>}
              {mail ? <div data-testid="order-customer-email" style={{ marginTop: "1rem" }}>
                <a className="icon-btn" href={mail.href}><Mail size={16} /> {mail.label}</a>
                <p className="subtle">Opens your own email with the message written for you. Read it, change anything you like, then send.</p>
              </div> : null}
              <h3 style={{ marginTop: "1rem" }}>Items</h3>
              {order.items.map((item) => <article className="settings-card" key={item.id} style={{ marginBottom: ".75rem" }}><strong>{item.product_name}</strong><p>{item.variant_title || "Default"}{item.sku ? ` · ${item.sku}` : ""}</p><p>{item.quantity} × {formatMoney(item.unit_price, order.currency)} = {formatMoney(item.line_total, order.currency)}</p></article>)}
              <div className="setup-form-grid">
                <label><span>Fulfillment status</span><select className="auth-input" disabled={Boolean(busy) || !mayChange("orders")} value={draft.status} onChange={(e) => setDrafts((current) => ({ ...current, [order.id]: { ...draft, status: e.target.value } }))}>{statusOptions.filter(([value]) => steps.includes(value)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                <label><span>Tracking number</span><input className="auth-input" disabled={Boolean(busy) || !mayChange("orders")} placeholder="Optional tracking number" value={draft.tracking} onChange={(e) => setDrafts((current) => ({ ...current, [order.id]: { ...draft, tracking: e.target.value } }))} /></label>
              </div>
              <div className="setup-form-grid" style={{ gridTemplateColumns: "1fr" }}>
                <label><span>Fulfillment note</span><textarea className="auth-input" disabled={Boolean(busy) || !mayChange("orders")} placeholder="Pickup instructions, shipping note, cancellation reason..." rows={4} value={draft.note} onChange={(e) => setDrafts((current) => ({ ...current, [order.id]: { ...draft, note: e.target.value } }))} /></label>
              </div>
              {mayChange("orders") ? <button className="wide-btn" disabled={Boolean(busy)} onClick={() => saveOrder(order)} type="button">{busy === order.id ? "Saving order..." : "Save order update"}</button> : null}
              <h3 style={{ marginTop: "1.25rem" }}>Order history</h3>
              {order.events.length === 0 ? <div className="empty-state">No order history yet.</div> : order.events.map((event) => <article className="settings-card" key={event.id} style={{ marginBottom: ".75rem" }}><strong>{humanize(event.event_type)}</strong><p>{event.from_status ? `${humanize(event.from_status)} → ` : ""}{event.to_status ? humanize(event.to_status) : ""}</p>{event.note ? <p>{event.note}</p> : null}<p>{new Date(event.created_at).toLocaleString("en-US")}</p></article>)}
            </div> : null}
          </section>
        );
      }) : null}
      {verified && data && data.matching > sortedOrders.length ? <p className="list-more">{limit < mostOrders ? <button className="icon-btn" disabled={loading} onClick={() => setLimit((now) => Math.min(now + orderStep, mostOrders))} type="button">Show more</button> : null} <span className="subtle">Showing the newest {sortedOrders.length.toLocaleString("en-US")} of {data.matching.toLocaleString("en-US")}.{limit < mostOrders ? "" : " Search to find an older one."}</span></p> : null}
    </section>{printing ? <PackingSlip slip={printing} formatMoney={(amount) => formatMoney(amount, orders.find((o) => o.order_number === printing.orderNumber)?.currency || "USD")} /> : null}</main>
  );
}
