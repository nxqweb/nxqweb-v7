import { useEffect, useState } from "react";
import { ClipboardList, LayoutDashboard, PackagePlus, ReceiptText, ShoppingBag } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";

type CommerceAccess = {
  allowed?: boolean;
  setup_status?: string | null;
};

export function ClientCommercePortalTab() {
  const [access, setAccess] = useState<CommerceAccess | null>(null);
  const [storeStatus, setStoreStatus] = useState("");

  useEffect(() => {
    let active = true;

    async function loadAccess() {
      if (!isSupabaseConfigured || !supabase) return;

      const sessionResult = await supabase.auth.getSession();
      if (!sessionResult.data.session) return;

      const result = await supabase.rpc("get_my_commerce_access");
      if (!active || result.error) return;
      const clientId = (await supabase.from("clients").select("id").eq("auth_user_id", sessionResult.data.session.user.id).maybeSingle()).data?.id as string | undefined;
      const store = clientId ? await supabase.from("commerce_storefronts").select("status").eq("client_id", clientId).limit(1).maybeSingle() : null;
      if (!active) return;

      setStoreStatus(store?.error ? "" : (store?.data?.status as string | undefined) ?? "");
      setAccess((result.data as CommerceAccess) || null);
    }

    void loadAccess();

    return () => {
      active = false;
    };
  }, []);

  if (!access?.allowed) return null;

  const setupStatus = access.setup_status || "draft";
  const storeIsOpen = storeStatus === "active";
  const setupNeedsAttention = !storeIsOpen && ["draft", "needs_more_info"].includes(setupStatus); // an open store is past the setup form, even if the form was never sent

  return (
    <section aria-label="Your store" className="panel panel-wide" data-testid="home-store-card">
      <div className="panel-title">
        <ShoppingBag size={20} />
        <div>
          <h2>Your store</h2>
          <p className="subtle">
            {storeIsOpen
              ? "Your store is open. Products, orders and everything else about it are here."
              : setupNeedsAttention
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
