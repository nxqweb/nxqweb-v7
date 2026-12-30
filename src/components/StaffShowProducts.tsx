import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Store } from "lucide-react";
import { formatUsd } from "../lib/format";
import { withCommerceReason } from "../lib/commerceRpcReason";
import { useShortList } from "../lib/shortList";
import { supabase } from "../lib/supabaseClient";
import { ListFinder, ListMore } from "./ListFinder";

type Product = { id: string; name: string; status: string; base_price: number | string | null };

const none: Product[] = [];
const nameOf = (product: Product) => product.name;

// The staff side of the "Live store" page: only which products shoppers can see. Opening the store, payments and its look stay with the main account.
export function StaffShowProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const list = useShortList(products ?? none, nameOf);
  const [asking, setAsking] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const result = supabase ? await supabase.rpc("get_my_commerce_catalog") : null;
    if (!result || result.error) { setError("The products could not be loaded right now. Please try again shortly."); return; }
    setProducts((result.data as { products?: Product[] } | null)?.products ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(product: Product) {
    if (!supabase || busy) return;
    const show = product.status !== "active";
    setBusy(product.id); setAsking(""); setError(""); setMessage("");
    const result = await supabase.rpc("set_my_commerce_product_live", { product_uuid: product.id, make_active: show });
    if (result.error) setError(withCommerceReason("That could not be changed. Everything is as it was.", result.error));
    else { setMessage(`${product.name} is now ${show ? "visible" : "hidden"} in the store.`); await load(); }
    setBusy("");
  }

  return (
    <main className="nxq-page"><section className="portal-shell">
      <div className="panel-title"><Store size={22} /><div><h1>Show or hide products</h1><p className="subtle">A new product stays hidden until somebody shows it here.</p></div></div>
      {error ? <div className="auth-error" role="alert">{error}</div> : null}
      {message ? <div className="auth-success" role="status">{message}</div> : null}
      {!products && !error ? <div className="empty-state" role="status">Loading products...</div> : null}
      {products?.length === 0 ? <div className="empty-state">No products yet. <a href="/client/commerce/products">Add the first one</a>.</div> : null}
      {products?.length ? <section className="panel panel-wide"><ListFinder label="Find a product" list={list} />{list.shown.map((product) => {
        const shown = product.status === "active", free = !(Number(product.base_price) > 0);
        return (
          <article className="owner-message-card" data-testid="staff-product" key={product.id}>
            <div className="staff-person"><strong>{product.name}</strong><span className="subtle">{formatUsd(Number(product.base_price ?? 0))} · {shown ? "Shoppers can see it" : "Hidden"}</span></div>
            {asking === product.id
              ? <div className="client-control-row"><span>{shown ? "Shoppers can't find or buy it until you show it again." : free ? "The price is $0, so shoppers would see it for free." : "Shoppers see it right away."}</span><button className="icon-btn" disabled={Boolean(busy)} onClick={() => void change(product)} type="button">{shown ? "Yes, hide it" : "Yes, show it"}</button><button className="icon-btn" onClick={() => setAsking("")} type="button">Never mind</button></div>
              : <button aria-label={`${shown ? "Hide" : "Show"} ${product.name}`} className="icon-btn" disabled={Boolean(busy)} onClick={() => setAsking(product.id)} type="button">{shown ? <EyeOff size={16} /> : <Eye size={16} />} {busy === product.id ? "Saving..." : shown ? "Hide" : "Show"}</button>}
          </article>
        );
      })}<ListMore list={list} /></section> : null}
    </section></main>
  );
}
