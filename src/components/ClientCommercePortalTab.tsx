import { useEffect, useState } from "react";
import { ClipboardList, LayoutDashboard, PackagePlus, ReceiptText, ShoppingBag } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type CommerceAccess = {
  allowed?: boolean;
  setup_status?: string | null;
};

export function ClientCommercePortalTab() {
  const [access, setAccess] = useState<CommerceAccess | null>(null);

  useEffect(() => {
    let active = true;

    async function loadAccess() {
      if (!isSupabaseConfigured || !supabase) return;

      const sessionResult = await supabase.auth.getSession();
      if (!sessionResult.data.session) return;

      const result = await supabase.rpc("get_my_commerce_access");
      if (!active || result.error) return;

      setAccess((result.data as CommerceAccess) || null);
    }

    void loadAccess();

    return () => {
      active = false;
    };
  }, []);

  if (!access?.allowed) return null;

  const setupStatus = access.setup_status || "draft";
  const setupNeedsAttention = ["draft", "needs_more_info"].includes(setupStatus);

  return (
    <section aria-label="Your store" className="panel panel-wide" data-testid="home-store-card">
      <div className="panel-title">
        <ShoppingBag size={20} />
        <div>
          <h2>Your store</h2>
          <p className="subtle">
            {setupNeedsAttention
              ? "New here? The guide walks you through it. You only need a store name to begin, and the rest of the setup form is optional."
              : setupStatus === "submitted"
                ? "We have your store setup and are checking it. You can add products in the meantime."
                : "Products, orders and everything else about your store."}
          </p>
        </div>
      </div>

      <div className="home-actions">
        {setupNeedsAttention
          ? <a className="wide-btn" href="/client/commerce/tutorial"><ClipboardList aria-hidden size={17} /> Start the step-by-step guide</a>
          : <a className="wide-btn" href="/client/commerce"><LayoutDashboard aria-hidden size={17} /> Open my store</a>}
        <a className="icon-btn" href="/client/commerce/products"><PackagePlus aria-hidden size={17} /> Products</a>
        {setupNeedsAttention
          ? <a className="icon-btn" href="/client/commerce/setup"><ClipboardList aria-hidden size={17} /> Store setup form</a>
          : <a className="icon-btn" href="/client/commerce/orders"><ReceiptText aria-hidden size={17} /> Orders</a>}
      </div>
    </section>
  );
}
