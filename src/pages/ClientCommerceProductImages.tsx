import { useEffect, useState } from "react";
import { ArrowLeft, Images } from "lucide-react";
import { CommerceNav } from "../components/CommerceNav";
import { ListFinder } from "../components/ListFinder";
import { ProductImageManager } from "../components/ProductImageManager";
import { useShortList } from "../lib/shortList";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { isMainLogin } from "../lib/staffAccess";

type ProductRow = {
  id: string;
  name: string;
  status: string;
  base_price: number;
};

type CatalogResult = {
  products?: ProductRow[];
};

const productText = (product: ProductRow) => product.name;

export function ClientCommerceProductImages() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const list = useShortList(products, productText);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  async function loadProducts() {
    setLoading(true);
    setLoaded(false);
    setError("");

    if (!isSupabaseConfigured || !supabase) {
      setError("Product photos are temporarily unavailable. No product-image changes were made.");
      setLoading(false);
      return;
    }

    const sessionResult = await supabase.auth.getSession();
    if (!sessionResult.data.session) {
      window.location.replace("/portal/login");
      return;
    }

    const result = await supabase.rpc("get_my_commerce_catalog");
    if (result.error) {
      setProducts([]);
      setSelectedProductId("");
      setError("Products could not be loaded right now. Please refresh and try again.");
      setLoading(false);
      return;
    }

    const catalog = (result.data as CatalogResult) || {};
    const loadedProducts = catalog.products || [];
    setProducts(loadedProducts);
    setSelectedProductId((current) =>
      loadedProducts.some((product) => product.id === current) ? current : loadedProducts[0]?.id || ""
    );
    setLoaded(true);
    setLoading(false);
  }

  useEffect(() => {
    void loadProducts();
  }, []);

  const selectedProduct = products.find((product) => product.id === selectedProductId);
  // While someone is searching, the product they are on stays in the list, so its photos never swap away by themselves.
  const choices = selectedProduct && !list.found.includes(selectedProduct) ? [selectedProduct, ...list.found] : list.found;

  return (
    <main className="nxq-page">
      <section className="portal-shell">
        <CommerceNav />

        <div className="panel-title panel-title-row">
          <div className="panel-title">
            <Images size={22} />
            <div>
              <h1>Product photos</h1>
              <p className="subtle">Upload, remove, and reorder real storefront images from your phone or computer.</p>
            </div>
          </div>
          {isMainLogin() ? <a className="icon-btn" href="/client/commerce">
            <ArrowLeft size={16} /> Commerce dashboard
          </a> : null}
        </div>

        <div className="notice-card">
          Upload up to 8 JPG, PNG, WEBP, or GIF photos per product. {isMainLogin() ? "Photos stay private until you make the product visible on the Live store page." : "Photos stay private until somebody shows the product on the Show or hide page."}
        </div>

        {error ? <div className="auth-error" role="alert">{error}</div> : null}
        {loading ? <div className="empty-state">Loading products...</div> : null}

        {!loading && loaded && products.length === 0 ? (
          <div className="empty-state">
            You have no products yet. Add one first, then come back here to add its photos. <a className="icon-btn" href="/client/commerce/products">Add a product</a>
          </div>
        ) : null}

        {!loading && loaded && products.length > 0 ? (
          <section className="panel panel-wide">
            <ListFinder label="Find a product" list={list} />
            <label className="auth-label">
              <span>Choose product</span>
              <select className="auth-input" value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)}>
                {choices.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} · ${Number(product.base_price || 0).toFixed(2)} · {product.status.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </label>

            {selectedProduct ? (
              <div className="setup-section-divider">
                <span>{selectedProduct.name}</span>
                <p>Photos you upload are only shown in your store once the product is visible.</p>
              </div>
            ) : null}

            {selectedProductId ? <ProductImageManager productId={selectedProductId} /> : null}
          </section>
        ) : null}
      </section>
    </main>
  );
}
