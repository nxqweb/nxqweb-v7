import { useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, CreditCard, Lock, Minus, Plus, Search, Share2, ShoppingCart, Store, Trash2, MessageSquareText } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { safePaymentUrl } from "../lib/safeUrl";
import { orderPaymentHref } from "../lib/paymentLinks";
import { fetchShopperProfile, saveShopperProfile } from "../lib/shopperApi";
import { storeLookFromRow, type StoreBranding } from "../lib/storeBranding";
import { buildEmailOrder, emailOrderLink, onlineMode, orderModeFromRow, type OrderMode } from "../lib/emailOrder";
import { StoreCredit } from "../components/StoreCredit";
import { StoreProductCard } from "../components/store/StoreProductCard";
import { StoreProductDialog } from "../components/store/StoreProductDialog";
import { StoreFilterBar } from "../components/store/StoreFilterBar";
import { StoreSearchBox } from "../components/store/StoreSearchBox";
import { StoreSkeleton } from "../components/store/StoreSkeleton";
import { cardModeFrom } from "../lib/storeCard";
import { useStoreCard } from "../lib/useStoreCard";
import { findProducts, filtersFromSearch, filtersToSearch, minProductsForFilters, noFilters, productsPerPage, relatedProducts, requestLabel, type StoreFilters } from "../lib/storeFilters";
import { mailtoHref, metaDescription, profileFromRow, profileHasContent, socialHref, telHref, type StoreProfile } from "../lib/storeProfile";
import { dedupeProfile, emptyWebsite, websiteFromRow, websiteHasInfo, websiteHasTop, type StoreWebsite } from "../lib/storeWebsiteContent";
import { StoreAnnouncement, StoreInfo, StoreMessageAndVerse } from "../components/StoreWebsiteSections";
import { mergeCheckoutAutofill, normalizeProfileInput, profileToCheckoutFields, shopperAccountPath, type ShopperProfileRow } from "../lib/shopperAccount";
import {
  addLine, cartCount, cartNeedsShipping, cartStorageKey, cartTotal, changeLine, firstSentence, formatMoney, friendlyCheckoutError, isStockRefusal, newCheckoutKey, productHash, refitCart, restoreCart, serializeCart, slugFromHash,
  stockLabel, validateCheckout, variantStock, type CartLine, type CheckoutErrors, type StoreProduct, type StoreVariant,
} from "../lib/storeCatalog";
import { recentOrderKey, recentOrderMinutesLeft, restoreRecentOrder, serializeRecentOrder, type RecentOrder } from "../lib/recentOrder";
import { cutoutLogo } from "../lib/logoCutout";
import { checkPublicForm, withFormPass } from "../lib/formGuard";
import { accentFromLogoUrl, autoLookVars } from "../lib/logoPalette";
import { noShipping, shippingFor, shippingHint, shippingRuleActive, shippingRuleFromRow, type DeliveryMethod, type ShippingRule } from "../lib/storeShipping";

type StoreData = { store: { name: string; slug: string; currency: string; stripe_payment_link?: string | null; paypal_url?: string | null; venmo_url?: string | null; payment_note?: string | null; card_checkout?: unknown }; products: StoreProduct[] };
type OrderResult = { order_number: string; total: number; currency: string; subtotal?: number; shipping_total?: number; delivery_method?: string; stripe_payment_link?: string | null; paypal_url?: string | null; venmo_url?: string | null; payment_note?: string | null };

export function PublicCommerceStorefront() {
  const slug = window.location.pathname.split("/").filter(Boolean)[1] || "";
  const [data, setData] = useState<StoreData | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);
  // The key for this checkout attempt. It stays the same for a retry of the same cart and is dropped when the cart changes or an order goes through.
  const checkoutKeyRef = useRef("");
  useEffect(() => { checkoutKeyRef.current = ""; }, [cart]);
  const [form, setForm] = useState({ name: "", email: "", phone: "", address: "" });
  const [fieldErrors, setFieldErrors] = useState<CheckoutErrors>({});
  const [accountsEnabled, setAccountsEnabled] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [saveToAccount, setSaveToAccount] = useState(true);
  const [note, setNote] = useState("");
  const [order, setOrder] = useState<OrderResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Card checkout: the store says whether it is on; the shopper pays on Stripe's page and comes back here.
  const card = useStoreCard(slug, () => setBusy(false));
  const { paid: cardPaid, reset: resetCard } = card;
  useEffect(() => { if (cardPaid && cartReady) { setCart([]); window.scrollTo?.({ top: 0 }); } }, [cardPaid, cartReady]);
  const errorRef = useRef<HTMLDivElement>(null);
  // The order button sits far below the top banner on a phone: bring a failure into view so a shopper who tapped it can see why nothing happened.
  useEffect(() => { if (error) errorRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [error]);
  const [profile, setProfile] = useState<StoreProfile | null>(null);
  const [customRequestsOpen, setCustomRequestsOpen] = useState(false);
  const [branding, setBranding] = useState<StoreBranding | null>(null); // this shop's own colors and logo (owner-set, migration 286)
  // The big logo in the showcase hero: a logo saved on a plain white background is turned transparent automatically (src/lib/logoCutout.ts), so nobody has to supply a special file.
  const [logoCut, setLogoCut] = useState<{ source: string; url: string; mark: string | null; size: number } | null>(null);
  // Automatic colors (owner decision 2026-11-24): when the owner has NOT set colors for this shop, they come from the client's own logo (src/lib/logoPalette.ts). Owner-set colors always win.
  const [autoLook, setAutoLook] = useState<{ source: string; vars: Record<string, string> } | null>(null);
  const ownerColors = branding ? Object.keys(branding.vars).length > 0 : false;
  useEffect(() => {
    const source = branding?.logo;
    if (!source || ownerColors) { setAutoLook(null); return; }
    let live = true;
    void accentFromLogoUrl(source).then((hex) => { const vars = hex ? autoLookVars(hex) : null; if (live && vars) setAutoLook({ source, vars }); });
    return () => { live = false; };
  }, [branding?.logo, ownerColors]);
  const autoVars = branding && !ownerColors && autoLook && autoLook.source === branding.logo ? autoLook.vars : null;
  const [searchOpen, setSearchOpen] = useState(false); // showcase stores: the search icon in the header
  const [filters, setFilters] = useState<StoreFilters>(() => filtersFromSearch(window.location.search));
  const [pages, setPages] = useState(1); // big catalogs show 24 products at a time
  // The filters are kept in the address bar, so a filtered view survives a reload and can be shared.
  function changeFilters(next: StoreFilters) {
    setFilters(next);
    setPages(1);
    window.history.replaceState(null, "", `${window.location.pathname}${filtersToSearch(next, window.location.search)}${window.location.hash}`);
  }
  useEffect(() => {
    const source = branding?.logo;
    if (!source) { setLogoCut(null); return; }
    let live = true;
    void cutoutLogo(source).then((found) => { if (live && found) setLogoCut({ source, url: found.full, mark: found.mark, size: found.size }); });
    return () => { live = false; };
  }, [branding?.logo]);
  const [paused, setPaused] = useState(false); // the owner paused or cancelled this business: the store stays visible but cannot take orders
  const [website, setWebsite] = useState<StoreWebsite | null>(null);
  const [orderCopied, setOrderCopied] = useState(false);
  // An order placed from this browser in the last two hours: after a refresh or a closed tab the shopper can still get back to the payment steps.
  const [recentOrder, setRecentOrder] = useState<{ order: RecentOrder; minutesLeft: number } | null>(null);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(recentOrderKey(slug));
      const found = restoreRecentOrder(raw, Date.now());
      if (found) setRecentOrder({ order: found, minutesLeft: recentOrderMinutesLeft(raw, Date.now()) });
      else if (raw) window.localStorage.removeItem(recentOrderKey(slug));
    } catch { /* private browsing: nothing to remember */ }
  }, [slug]);
  function forgetRecentOrder() {
    try { window.localStorage.removeItem(recentOrderKey(slug)); } catch { /* nothing stored */ }
    setRecentOrder(null);
  }
  // "Order by email" stores (migration 270): the checkout builds an email to the shop instead of creating an online order.
  const [orderMode, setOrderMode] = useState<OrderMode>(onlineMode);
  // The shop's shipping rule (draft migration 08). Until that exists, or when the shop set none, nothing about checkout changes.
  const [shippingRule, setShippingRule] = useState<ShippingRule>(noShipping);
  const [deliveryChoice, setDeliveryChoice] = useState<DeliveryMethod>("ship");
  const [emailOrder, setEmailOrder] = useState<{ href: string; text: string; shortened: boolean } | null>(null);
  const [emailCopied, setEmailCopied] = useState(false);
  const [openSlug, setOpenSlug] = useState(() => slugFromHash(window.location.hash));
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  const itemCount = useMemo(() => cartCount(cart), [cart]);
  const total = useMemo(() => cartTotal(cart), [cart]);
  const needsShipping = useMemo(() => cartNeedsShipping(cart), [cart]);
  const shippingOn = orderMode.mode === "online" && shippingRuleActive(shippingRule);
  const delivery: DeliveryMethod = shippingOn && shippingRule.pickupAllowed && deliveryChoice === "pickup" ? "pickup" : "ship";
  const shippingFee = shippingOn ? shippingFor(shippingRule, total, needsShipping, delivery) : 0;
  const addressNeeded = needsShipping && delivery !== "pickup";
  const openProduct = useMemo(() => (openSlug && data ? data.products.find((p) => p.slug === openSlug) ?? null : null), [openSlug, data]);

  const cardMode = orderMode.mode === "online" ? cardModeFrom(data?.store.card_checkout) : "off";
  const otherWays = Boolean(data && (safePaymentUrl("stripe", data.store.stripe_payment_link) || safePaymentUrl("paypal", data.store.paypal_url) || safePaymentUrl("venmo", data.store.venmo_url)));
  // A changed cart, address or delivery choice is a new checkout, so an earlier card page can never be reused for it.
  useEffect(() => { resetCard(); }, [resetCard, cart, form, note, delivery]);

  function showToast(message: string) {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 3500);
  }
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  async function load() {
    if (!isSupabaseConfigured || !supabase) { setError("Storefront is unavailable."); setLoading(false); return; }
    // The About block and the sign-in option do not depend on the store response, so they load alongside it (no late layout jump).
    void loadAccountHelp();
    void loadProfile();
    void loadCustomRequests();
    void loadWebsiteContent();
    // The ordering style (online, email or menu) is waited for too, so an email or menu shop never flashes the online checkout first.
    const modeLoad = loadOrderMode();
    const result = await supabase.rpc("get_public_stripe_ready_commerce_storefront", { store_slug_value: slug });
    // Never wait longer than 3 seconds for it: a slow answer must not keep an otherwise ready store on the loading screen.
    await Promise.race([modeLoad, new Promise((resolve) => window.setTimeout(resolve, 3000))]);
    if (result.error || !result.data) setError("This storefront is not open yet.");
    else setData(result.data as StoreData);
    setLoading(false);
  }

  async function copyOrderNumber() {
    if (!order) return;
    try { await navigator.clipboard.writeText(order.order_number); setOrderCopied(true); window.setTimeout(() => setOrderCopied(false), 2500); }
    catch { setError("Could not copy automatically. Please write down your order number."); }
  }

  // How this store takes orders. Any failure (including the function not existing yet) means normal online ordering.
  async function loadOrderMode() {
    if (!supabase) return;
    const statusLoad = Promise.all([loadStoreStatus(), loadStoreLook(), loadShippingRule()]); // paused or cancelled shops: asked alongside, so a paused store never flashes the cart first
    try {
      const result = await supabase.rpc("get_public_store_order_mode", { store_slug_value: slug });
      if (!result.error && result.data) setOrderMode(orderModeFromRow(result.data));
    } catch { /* online ordering */ }
    await statusLoad;
  }

  // The shop's shipping fee and pickup option. Any failure (or an older database) means no fee and the normal order path.
  async function loadShippingRule() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_store_shipping", { store_slug_value: slug });
      if (!result.error) setShippingRule(shippingRuleFromRow(result.data));
    } catch { /* no shipping fee */ }
  }

  // The shop's own look. Any failure (or an older database) means the normal default theme.
  async function loadStoreLook() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_store_look", { store_slug_value: slug });
      if (!result.error) setBranding(storeLookFromRow(result.data));
    } catch { /* default look */ }
  }

  // A paused or cancelled business keeps its page visible but cannot take orders or requests. Any failure (or an older database) means open.
  async function loadStoreStatus() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_store_status", { store_slug_value: slug });
      if (!result.error && result.data && (result.data as { accepting?: unknown }).accepting === false) setPaused(true);
    } catch { /* open */ }
  }

  function sendEmailOrder() {
    if (cart.length === 0) return;
    const problems = validateCheckout(form, needsShipping);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) {
      setError("Please check the details marked below.");
      const first = (["name", "email", "address"] as const).find((key) => problems[key]);
      if (first) window.setTimeout(() => document.getElementById(`field-${first}`)?.focus(), 0);
      return;
    }
    setError("");
    const built = buildEmailOrder({ storeName: data?.store.name || "the shop", lines: cart, currency: data?.store.currency || "USD", customer: form, note, needsShipping });
    const { href, shortened } = emailOrderLink(orderMode.email, built.subject, built.body);
    if (!href) { setError("This store cannot take email orders right now. Please contact the shop."); return; }
    setEmailOrder({ href, shortened, text: `To: ${orderMode.email}\nSubject: ${built.subject}\n\n${built.body}` });
    window.setTimeout(() => document.getElementById("email-order-panel")?.scrollIntoView({ block: "center" }), 0);
  }

  async function copyEmailOrder() {
    if (!emailOrder) return;
    try { await navigator.clipboard.writeText(emailOrder.text); setEmailCopied(true); window.setTimeout(() => setEmailCopied(false), 2500); }
    catch { setError("Could not copy automatically. Please select the text and copy it."); }
  }

  function finishEmailOrder() {
    setCart([]);
    setEmailOrder(null);
    showToast("Thank you! The shop will reply by email.");
  }

  // Optional About and contact. Any failure (including the function not existing yet) just hides the block.
  async function loadProfile() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_store_profile", { store_slug_value: slug });
      if (result.error || !result.data) return;
      const next = profileFromRow(result.data);
      if (profileHasContent(next)) setProfile(next);
    } catch { /* the store works without it */ }
  }

  // The owner's optional "Website content" (announcement, message, verse, story, hours, policies, social links). Any failure just hides it: the store works without it.
  async function loadWebsiteContent() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_commerce_website_content", { store_slug_value: slug });
      if (result.error || !result.data) return;
      const next = websiteFromRow(result.data);
      if (next.announcement || websiteHasTop(next) || websiteHasInfo(next)) setWebsite(next);
    } catch { /* the store works without it */ }
  }

  // The "Request a custom order" card shows only when this shop has switched customer requests on. The form function refuses a shop that has not, so any failure just hides the card.
  async function loadCustomRequests() {
    if (!supabase) return;
    try {
      const result = await supabase.rpc("get_public_commerce_request_form", { store_slug_input: slug });
      if (!result.error && result.data) setCustomRequestsOpen(true);
    } catch { /* the store works without it */ }
  }

  // Optional shopper accounts: never blocks guest checkout. Any failure here is ignored on purpose.
  async function loadAccountHelp() {
    if (!supabase) return;
    try {
      const status = await supabase.rpc("get_public_store_accounts_status", { store_slug_value: slug });
      if (!(status.data as { accounts_enabled?: boolean } | null)?.accounts_enabled) return;
      setAccountsEnabled(true);
      const session = await supabase.auth.getSession();
      if (!session.data.session) return;
      const profileResult = await fetchShopperProfile(slug);
      if (profileResult.error || !profileResult.data) return;
      setSignedIn(true);
      setForm((current) => mergeCheckoutAutofill(current, profileToCheckoutFields(profileResult.data as ShopperProfileRow)));
    } catch { /* guest checkout continues */ }
  }

  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- storefront slug is fixed for this mounted route

  // The browser tab and shared links show the store's own name, not the platform app title.
  useEffect(() => {
    const name = data?.store.name;
    if (!name) return;
    const previous = document.title;
    document.title = name;
    return () => { document.title = previous; };
  }, [data?.store.name]);

  // Link previews and search results show a short summary of the shop when the owner wrote an About.
  useEffect(() => {
    const about = profile?.about;
    if (!about) return;
    let tag = document.querySelector('meta[name="description"]') as HTMLMetaElement | null;
    const created = !tag;
    const previous = tag?.getAttribute("content") ?? null;
    if (!tag) { tag = document.createElement("meta"); tag.setAttribute("name", "description"); document.head.appendChild(tag); }
    tag.setAttribute("content", metaDescription(about));
    return () => { if (created) tag?.remove(); else if (previous !== null) tag?.setAttribute("content", previous); };
  }, [profile?.about]);

  // The cart is remembered in this browser (ids and quantities only) so a refresh does not lose it. Prices and stock always come fresh from the store.
  useEffect(() => {
    if (!data || cartReady) return;
    try { setCart(restoreCart(window.localStorage.getItem(cartStorageKey(slug)), data.products)); } catch { /* private browsing: start with an empty cart */ }
    setCartReady(true);
  }, [data, cartReady, slug]);
  useEffect(() => {
    if (!cartReady) return;
    try { if (cart.length === 0) window.localStorage.removeItem(cartStorageKey(slug)); else window.localStorage.setItem(cartStorageKey(slug), serializeCart(cart)); } catch { /* cosmetic */ }
  }, [cart, cartReady, slug]);

  // An email order built from an older cart would be wrong, so any cart change removes it and the shopper presses the button again.
  useEffect(() => { setEmailOrder(null); }, [cart]);

  // A product link (#product-name) opens that product, and the browser's back button closes it.
  useEffect(() => {
    const onHash = () => setOpenSlug(slugFromHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  function openProductView(product: StoreProduct) {
    window.history.replaceState(null, "", productHash(product.slug));
    setOpenSlug(product.slug);
  }
  function closeProductView() {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    setOpenSlug("");
  }

  function add(product: StoreProduct, variant: StoreVariant, count = 1) {
    const result = addLine(cart, product, variant, count);
    setCart(result.cart);
    showToast(result.capped ? "That is all we have in stock right now." : `Added ${product.name} to your cart.`);
  }

  function changeQuantity(variantId: string, delta: number) {
    const result = changeLine(cart, variantId, delta);
    setCart(result.cart);
    if (result.capped) showToast("That is all we have in stock right now.");
  }

  async function shareStore() {
    if (!data) return;
    const url = `${window.location.origin}${window.location.pathname}`;
    try {
      if (typeof navigator.share === "function") await navigator.share({ title: data.store.name, url });
      else { await navigator.clipboard.writeText(url); showToast("Store link copied."); }
    } catch { /* the visitor closed the share sheet */ }
  }

  // Stock changed while the customer was shopping: get fresh numbers and fit the cart to them, so the next try can work.
  async function refitToStock(): Promise<boolean> {
    const fresh = supabase ? await supabase.rpc("get_public_stripe_ready_commerce_storefront", { store_slug_value: slug }) : null;
    if (!fresh || fresh.error || !fresh.data) return false;
    const freshData = fresh.data as StoreData;
    const refit = refitCart(cart, freshData.products);
    setData(freshData);
    setCart(refit.cart);
    return refit.changed;
  }

  async function saveDetailsToAccount() {
    if (!signedIn || !saveToAccount) return;
    const saved = normalizeProfileInput({ fullName: form.name, phone: form.phone, address: form.address });
    if (saved.ok) await saveShopperProfile(slug, saved.payload);
  }

  // Pays by card when the store takes cards; byLink is the "pay another way" button (the store's own PayPal, Venmo or Stripe link).
  async function placeOrder(byLink = false) {
    if (!supabase || cart.length === 0) return;
    const problems = validateCheckout(form, addressNeeded);
    setFieldErrors(problems);
    if (Object.keys(problems).length > 0) {
      setError("Please check the details marked below.");
      // Take the customer straight to the first box that needs attention.
      const first = (["name", "email", "address"] as const).find((key) => problems[key]);
      if (first) window.setTimeout(() => document.getElementById(`field-${first}`)?.focus(), 0);
      return;
    }
    setBusy(true); setError("");
    const items = cart.map((item) => ({ variant_id: item.variant.id, quantity: item.quantity }));
    const customer = {
      name: form.name,
      email: form.email,
      phone: form.phone,
      note,
      shipping_address: { address: form.address },
      ...(shippingOn ? { delivery_method: delivery } : {}),
    };
    const guard = await checkPublicForm("order", slug);
    if (!guard.allowed) { setError(guard.message); setBusy(false); return; }
    if (cardMode !== "off" && !byLink) {
      try { await saveDetailsToAccount(); } catch { /* never in the way of paying */ }
      const problem = await card.pay({ items, customer });
      if (!problem) return; // the browser is on its way to Stripe's page
      setError(problem.stock && await refitToStock() ? `${problem.message} Your cart was updated to what is available now.` : problem.message);
      setBusy(false);
      return;
    }
    if (!checkoutKeyRef.current) checkoutKeyRef.current = newCheckoutKey();
    const result = await withFormPass(supabase.rpc(shippingOn ? "create_public_store_order_with_shipping" : "create_public_stripe_ready_direct_payment_order", {
      store_slug_value: slug,
      items_payload: items,
      customer_payload: { ...customer, idempotency_key: checkoutKeyRef.current },
    }), guard.pass);
    if (result.error) {
      let message = friendlyCheckoutError(result.error.message);
      if (isStockRefusal(result.error.message) && await refitToStock()) message = `${message} Your cart was updated to what is available now.`;
      setError(message);
    } else {
      setOrder(result.data as OrderResult);
      try { window.localStorage.setItem(recentOrderKey(slug), serializeRecentOrder(result.data as OrderResult, Date.now())); } catch { /* the steps stay on screen */ }
      setRecentOrder(null);
      setCart([]);
      setToast("");
      await saveDetailsToAccount();
    }
    setBusy(false);
  }

  const setField = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (key === "name" || key === "email" || key === "address") setFieldErrors((current) => ({ ...current, [key]: undefined }));
  };

  if (loading) return <StoreSkeleton />;
  if (!data) return <main className="nxq-page store-theme"><section className="portal-shell"><h1>Store unavailable</h1><div className="auth-error" role="alert">{error || "Store unavailable."}</div><p className="subtle">If a shop gave you this link, please check back soon.</p></section></main>;

  const currency = data.store.currency;
  // Search, categories, filters and sorting work on the products already on the page (no server call, nothing is stored).
  const filterBar = data.products.length >= minProductsForFilters;
  const results = findProducts(data.products, filterBar || branding?.logo ? filters : noFilters);
  const visibleProducts = results.exact;
  const closeProducts = pages * productsPerPage >= visibleProducts.length ? results.close : []; // guesses come after everything that really matches
  const asked = filters.query.trim();
  // A category or price button can hide what the shopper is asking for; the empty page then offers to look in the whole store.
  const elsewhere = visibleProducts.length + closeProducts.length === 0 && asked ? findProducts(data.products, { ...noFilters, query: filters.query }) : null;
  const elsewhereCount = elsewhere ? elsewhere.exact.length + elsewhere.close.length : 0;
  const productCard = (product: StoreProduct) => <StoreProductCard key={product.id} product={product} currency={currency} onOpen={openProductView} onAdd={add} viewOnly={orderMode.mode === "menu" || paused} />;
  const pageProducts = visibleProducts.slice(0, pages * productsPerPage);
  const tagline = profile?.about ? firstSentence(profile.about) : orderMode.mode === "menu" ? "Take a look at our menu." : "Order directly from the shop.";

  return (
    <main className="nxq-page store-theme" id="top" data-branded={branding ? "true" : undefined} data-auto-look={autoVars ? "true" : undefined} data-showcase={branding?.logo ? "true" : undefined} data-look-font={branding?.serifHeadings ? "serif" : undefined} style={branding ? ({ ...branding.vars, ...(autoVars ?? {}), ...(branding.background ? { "--store-bg-overlay": String(branding.backgroundOverlay) } : {}), ...(logoCut && logoCut.source === branding.logo ? { "--showcase-logo-size": `${logoCut.size}px` } : {}) } as React.CSSProperties) : undefined}>
      {branding?.background ? <div className="store-bg-image" aria-hidden="true"><img src={branding.background} alt="" decoding="async" /></div> : null}
      {branding?.logo ? <div className="store-bg-logo" aria-hidden="true"><img src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /></div> : null}
      <section className="portal-shell">
      <StoreAnnouncement website={website} />
      <div className="panel-title panel-title-row store-header"><div className="panel-title">{branding?.logo ? <img className="store-logo" src={logoCut && logoCut.source === branding.logo && logoCut.mark ? logoCut.mark : branding.logo} data-mark={logoCut && logoCut.source === branding.logo && logoCut.mark ? "true" : undefined} alt="" width={64} height={64} /> : <Store size={24} />}<div><h1>{data.store.name}</h1><p className="subtle">{orderMode.mode === "menu" ? "Menu · call or email to order" : orderMode.mode === "email" ? "Order by email · the shop replies with how to pay" : "Secure order request · payment goes directly to this business"}</p></div></div>{branding?.logo ? <nav className="store-nav" aria-label="Store sections"><a href="#top">Home</a><a href="#products">Shop</a><a href="#store-about">About</a><a href="#store-about">Contact</a></nav> : null}<div>{branding?.logo ? <button className="icon-btn store-search-btn" type="button" aria-label="Search products" aria-expanded={filterBar ? undefined : searchOpen} onClick={() => { if (filterBar) document.getElementById("store-find")?.focus(); else setSearchOpen((open) => !open); }}><Search size={18} /></button> : null}{accountsEnabled ? <a className="icon-btn" href={shopperAccountPath(slug)}>{signedIn ? "My account" : "Sign in"}</a> : null} <button className="icon-btn" type="button" onClick={() => void shareStore()} aria-label="Share this store"><Share2 size={16} /> Share</button> {!order && orderMode.mode !== "menu" && !paused ? <a className="store-cart-link" href="#store-cart" aria-label={`Cart, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}><ShoppingCart size={20} /> {itemCount}</a> : null}</div></div>
      {branding?.logo && searchOpen ? <div className="store-search" role="search"><StoreSearchBox id="store-search-input" query={filters.query} onQuery={(query) => changeFilters({ ...filters, query })} onDone={() => document.getElementById("products")?.scrollIntoView({ block: "start" })} autoFocus /></div> : null}
      {error ? <div className="auth-error" role="alert" ref={errorRef}>{error}</div> : null}
      {customRequestsOpen && !order && !paused ? <section className="notice-card" data-testid="custom-request-card" aria-label="Custom orders"><strong>Want something made just for you?</strong><p>Tell the shop what you have in mind. You can add a photo or a link, and the shop replies to say if it can make it.</p><a className="icon-btn" href={`/store/request?store=${encodeURIComponent(slug)}`}><MessageSquareText size={16} /> Request a custom order</a></section> : null}
      {card.checking ? <section className="notice-card" role="status" data-testid="card-checking"><strong>Checking your payment...</strong><p>This takes a few seconds. Please keep this page open.</p></section> : null}
      {card.left ? <section className="notice-card" role="status" data-testid="card-left"><p>{card.left}</p><a className="icon-btn" href="#store-cart">Back to my cart</a></section> : null}
      {card.waiting ? <section className="notice-card" role="status" data-testid="card-waiting"><strong>Your payment is still being confirmed.</strong><p>Please do not pay again. If it went through, Stripe emails you a receipt.</p><button className="icon-btn" type="button" onClick={() => void card.checkAgain()}>Check again</button></section> : null}
      {cardPaid ? <section className="panel panel-wide store-paid" role="status" data-testid="card-paid">
        <h2><CircleCheck size={24} aria-hidden="true" /> Thank you! Your order is paid.</h2>
        <p>Order <strong>{cardPaid.orderNumber}</strong> for <strong>{formatMoney(cardPaid.total, cardPaid.currency)}</strong>. {data.store.name} has your order and will get it ready.</p>
        <p className="subtle">{cardPaid.test ? "This was a test. No real money moved." : "Your card receipt is on its way to your email. Keep your order number in case you contact the shop."}</p>
        <a className="icon-btn" href="#products">Keep shopping</a>
      </section> : null}
      {!order && recentOrder ? <section className="notice-card" data-testid="recent-order-card" aria-label="Your recent order">
        <strong>You placed order {recentOrder.order.order_number} for {formatMoney(recentOrder.order.total, recentOrder.order.currency)}.</strong>
        <p>Not paid yet? The shop is holding your items{recentOrder.minutesLeft > 0 ? ` for about ${recentOrder.minutesLeft} more ${recentOrder.minutesLeft === 1 ? "minute" : "minutes"}` : ""}. You do not need to order again.</p>
        <button className="wide-btn" type="button" onClick={() => { setOrder(recentOrder.order); setRecentOrder(null); window.scrollTo?.({ top: 0 }); }}>Show how to pay</button>
        <button className="icon-btn" type="button" onClick={forgetRecentOrder}>I already paid</button>
      </section> : null}
      {!order ? <StoreMessageAndVerse website={website} /> : null}

      {order ? <section className="panel panel-wide">
        <h2>Order {order.order_number} created</h2>
        <p>Your total is <strong>{formatMoney(order.total, order.currency)}</strong>{Number(order.shipping_total) > 0 ? <> (includes {formatMoney(Number(order.shipping_total), order.currency)} shipping)</> : null}.</p>
        {order.delivery_method === "pickup" ? <p data-testid="store-pickup-note">You chose pickup.{shippingRule.pickupNote ? ` ${shippingRule.pickupNote}` : " The shop will tell you when and where."}</p> : null}
        <div className="notice-card"><strong>Payment step</strong><p>{order.payment_note || "Include your order number in the payment note."}</p><p>Use order number: <strong>{order.order_number}</strong></p></div>
        <ol className="store-next-steps" data-testid="store-next-steps">
          <li>Pay with the button below and put order number <strong>{order.order_number}</strong> in the payment note.</li>
          <li>Please pay soon: the shop holds your items for 2 hours.</li>
          <li>The shop confirms your payment once it arrives in their account.</li>
          <li>Keep your order number. Use it if you contact the shop about this order.</li>
        </ol>
        <button className="icon-btn" type="button" onClick={() => void copyOrderNumber()}>{orderCopied ? "Order number copied" : "Copy order number"}</button>
        {(() => {
          const context = { orderNumber: order.order_number, total: Number(order.total), currency: order.currency, email: form.email };
          const stripeHref = orderPaymentHref("stripe", safePaymentUrl("stripe", order.stripe_payment_link), context);
          const paypalHref = orderPaymentHref("paypal", safePaymentUrl("paypal", order.paypal_url), context);
          const venmoHref = orderPaymentHref("venmo", safePaymentUrl("venmo", order.venmo_url), context);
          return <>
            <div className="settings-grid">
              {stripeHref ? <a className="wide-btn" href={stripeHref} target="_blank" rel="noreferrer">Continue to Stripe</a> : null}
              {paypalHref ? <a className="wide-btn" href={paypalHref} target="_blank" rel="noreferrer">Pay with PayPal</a> : null}
              {venmoHref ? <a className="wide-btn" href={venmoHref} target="_blank" rel="noreferrer">Pay with Venmo</a> : null}
            </div>
            {stripeHref ? <p className="subtle">On the payment page, please pay exactly {formatMoney(order.total, order.currency)} for order {order.order_number}.</p> : null}
          </>;
        })()}
        <p className="subtle">The business will confirm the payment after it arrives in their account.</p>
      </section> : <>
        {emailOrder ? <section className="panel panel-wide" id="email-order-panel" data-testid="email-order-panel">
          <h2>Almost done: send your order email</h2>
          {emailOrder.shortened ? <div className="notice-card" role="note" data-testid="email-order-shortened">Your order is long, so the email link may show only part of it. If anything is missing, press <strong>Copy order text</strong> and paste the whole order into an email instead.</div> : null}
          <ol className="store-next-steps">
            <li>Press <strong>Open my email app</strong>. Your email opens with the order already written. Press send.</li>
            <li>If nothing opens, press <strong>Copy order text</strong> and paste it into an email to <strong>{orderMode.email}</strong>.</li>
            <li>The shop replies with how to pay and when to expect your order.</li>
          </ol>
          <div className="settings-grid">
            <a className="wide-btn" href={emailOrder.href} data-testid="email-order-link">Open my email app</a>
            <button className="icon-btn" type="button" onClick={() => void copyEmailOrder()}>{emailCopied ? "Order text copied" : "Copy order text"}</button>
            <button className="icon-btn" type="button" onClick={finishEmailOrder}>I sent it, clear my cart</button>
          </div>
          <p className="subtle">Nothing is charged and no stock is held until the shop confirms your order by email.</p>
        </section> : null}
        {paused ? <section className="notice-card" role="status" data-testid="store-paused"><strong>This shop is not taking new orders right now.</strong><p>You can still look around. Please check back soon.</p></section> : null}
        {data.products.length > 0 ? <section className="store-hero" aria-label="Welcome" data-testid="store-hero">
          {branding?.logo ? <img className="store-hero-logo" src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /> : null}
          <div className="store-hero-copy">
            {branding?.logo ? <h2 className="store-hero-title">{data.store.name}</h2> : null}
            <p className="store-hero-text">{tagline}</p>
            <a className="wide-btn store-hero-cta" href="#products">{orderMode.mode === "menu" ? "See the menu" : paused ? "Look around" : "Shop now"}</a>
          </div>
        </section> : null}

        {orderMode.mode === "menu" ? <section className="panel panel-wide store-how-to-order" data-testid="menu-how-to-order" aria-label="How to order">
          <h2>How to order</h2>
          <p>Call or email the shop to place your order.</p>
          <div className="settings-grid">
            {telHref(orderMode.phone) ? <a className="wide-btn" href={telHref(orderMode.phone)}>Call {orderMode.phone}</a> : null}
            {mailtoHref(orderMode.email) ? <a className="wide-btn" href={mailtoHref(orderMode.email)}>Email {orderMode.email}</a> : null}
          </div>
        </section> : null}

        {branding?.logo && data.products.length > 0 ? <h2 className="store-section-title" data-testid="store-section-title">{orderMode.mode === "menu" ? "Our menu" : "Our products"}</h2> : null}
        {branding?.logo && data.products.length === 0 ? <img className="store-opening-logo" src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /> : null}
        {filterBar ? <StoreFilterBar products={data.products} filters={filters} results={results} currency={currency} viewOnly={orderMode.mode === "menu" || paused} onChange={changeFilters} /> : null}
        <section className="settings-grid store-product-grid" id="products" aria-label="Products">
          {data.products.length === 0 ? <div className="empty-state store-empty"><strong>Our shop is opening soon.</strong><p>New products are on the way. Please check back soon.</p></div>
            : visibleProducts.length + closeProducts.length === 0 ? <div className="empty-state store-empty" data-testid="store-search-empty"><strong>Nothing matches that search.</strong><p>Try a different word, or clear the search.</p>{elsewhereCount > 0 ? <button className="wide-btn" type="button" onClick={() => changeFilters({ ...noFilters, query: filters.query, sort: filters.sort })}>Look in the whole store ({elsewhereCount})</button> : null}<button className="icon-btn" type="button" onClick={() => changeFilters({ ...noFilters, sort: filters.sort })}>Show all products</button></div>
            : pageProducts.map(productCard)}
          {closeProducts.length > 0 ? <h3 className="store-close-title" data-testid="store-close-title">{results.relaxed ? `Nothing ${requestLabel(results.request, (value) => formatMoney(value, currency))} right now. These come closest.` : visibleProducts.length > 0 ? "Close to what you asked for" : `Close matches for \u201c${asked}\u201d`}</h3> : null}
          {closeProducts.map(productCard)}
        </section>
        {pageProducts.length < visibleProducts.length ? <div className="store-more"><p className="subtle">Showing {pageProducts.length} of {visibleProducts.length}</p><button className="icon-btn" type="button" onClick={() => setPages((now) => now + 1)}>Show more products</button></div> : null}

        {orderMode.mode === "menu" || paused ? null : <>
        <section className="panel panel-wide" id="store-cart" style={{ marginTop: "1rem" }}>
          <div className="panel-title"><ShoppingCart size={20} /><div><h2>Your cart</h2><p className="subtle">{orderMode.mode === "email" ? "The shop confirms prices and availability when it replies." : "Prices are verified by the store before the order is created."}</p></div></div>
          {cart.length === 0 ? <div className="empty-state">Your cart is empty.</div> : cart.map((item) => {
            const max = variantStock(item.variant).max;
            return <article className="settings-card store-cart-line" key={item.variant.id}>
              <div className="panel-title panel-title-row"><div><strong>{item.product.name}</strong><p>{item.variant.title !== "Default" ? item.variant.title : ""}</p></div><strong>{formatMoney(item.variant.price * item.quantity, currency)}</strong></div>
              <div className="store-qty-row">
                <button className="icon-btn" onClick={() => changeQuantity(item.variant.id, -1)} type="button" aria-label={`Fewer ${item.product.name}`}><Minus size={15} /></button>
                <span className="store-qty"><span className="sr-only">Quantity </span>{item.quantity}</span>
                <button className="icon-btn" onClick={() => changeQuantity(item.variant.id, 1)} type="button" aria-label={`More ${item.product.name}`} disabled={item.quantity >= max}><Plus size={15} /></button>
                <button className="icon-btn store-remove" onClick={() => changeQuantity(item.variant.id, -item.quantity)} type="button" aria-label={`Remove ${item.product.name} from the cart`}><Trash2 size={15} /> Remove</button>
                {stockLabel(item.variant).startsWith("Only") ? <span className="store-line-note">{stockLabel(item.variant)}</span> : null}
              </div>
            </article>;
          })}
          {shippingOn && needsShipping ? <div data-testid="store-shipping-lines">
            <p>Subtotal: {formatMoney(total, currency)}</p>
            <p>{delivery === "pickup" ? "Pickup" : "Shipping"}: {shippingFee > 0 ? formatMoney(shippingFee, currency) : "Free"}</p>
            {shippingHint(shippingRule, total, needsShipping, delivery, (amount) => formatMoney(amount, currency)) ? <p className="subtle">{shippingHint(shippingRule, total, needsShipping, delivery, (amount) => formatMoney(amount, currency))}</p> : null}
          </div> : null}
          <h3>Total: {formatMoney(total + shippingFee, currency)}</h3>
        </section>

        {cart.length > 0 ? <form className="panel panel-wide" noValidate onSubmit={(event) => { event.preventDefault(); if (orderMode.mode === "email") sendEmailOrder(); else void placeOrder(); }}>
          <h2>Customer details</h2>
          {shippingOn && shippingRule.pickupAllowed ? <fieldset className="store-delivery-choice" data-testid="store-delivery-choice"><legend>How do you want to get your order?</legend>
            <label><input type="radio" name="delivery" checked={delivery === "ship"} onChange={() => setDeliveryChoice("ship")} /> <span>Ship it to me</span></label>
            <label><input type="radio" name="delivery" checked={delivery === "pickup"} onChange={() => { setDeliveryChoice("pickup"); setFieldErrors((current) => ({ ...current, address: undefined })); }} /> <span>I will pick it up (free)</span></label>
            {delivery === "pickup" && shippingRule.pickupNote ? <p className="subtle">{shippingRule.pickupNote}</p> : null}
          </fieldset> : null}
          <div className="setup-form-grid">
            <label><span>Name <em className="required-mark">(required)</em></span><input className="auth-input" id="field-name" autoComplete="name" maxLength={160} value={form.name} aria-invalid={fieldErrors.name ? true : undefined} aria-describedby={fieldErrors.name ? "err-name" : undefined} onChange={(e) => setField("name", e.target.value)} />{fieldErrors.name ? <small className="store-field-error" id="err-name">{fieldErrors.name}</small> : null}</label>
            <label><span>Email <em className="required-mark">(required)</em></span><input className="auth-input" id="field-email" type="email" autoComplete="email" maxLength={254} value={form.email} aria-invalid={fieldErrors.email ? true : undefined} aria-describedby={fieldErrors.email ? "err-email" : undefined} onChange={(e) => setField("email", e.target.value)} />{fieldErrors.email ? <small className="store-field-error" id="err-email">{fieldErrors.email}</small> : null}</label>
            <label><span>Phone <em className="optional-tag">(optional)</em></span><input className="auth-input" type="tel" autoComplete="tel" maxLength={80} value={form.phone} onChange={(e) => setField("phone", e.target.value)} /></label>
            <label><span>Shipping address {addressNeeded ? <em className="required-mark">(required)</em> : <em className="optional-tag">{delivery === "pickup" ? "(not needed for pickup)" : "(not needed for pickup items)"}</em>}</span><input className="auth-input" id="field-address" autoComplete="street-address" maxLength={1000} value={form.address} aria-invalid={fieldErrors.address ? true : undefined} aria-describedby={fieldErrors.address ? "err-address" : undefined} onChange={(e) => setField("address", e.target.value)} />{fieldErrors.address ? <small className="store-field-error" id="err-address">{fieldErrors.address}</small> : null}</label>
          </div>
          <label><span>Order note <em className="optional-tag">(optional)</em></span><textarea className="auth-input" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {signedIn ? <label style={{ display: "flex", gap: ".6rem", alignItems: "center" }}><input type="checkbox" checked={saveToAccount} onChange={(e) => setSaveToAccount(e.target.checked)} /><span>Save these details to my account for next time</span></label> : null}
          <button className="wide-btn" disabled={busy || card.checking} type="submit">{orderMode.mode === "email" ? "Email my order" : cardMode !== "off" ? <><CreditCard size={18} aria-hidden="true" /> {busy ? "Opening the card page..." : `Pay ${formatMoney(total + shippingFee, currency)} by card`}</> : busy ? "Creating order..." : "Place order and continue to payment"}</button>
          {cardMode !== "off" ? <div className="store-card-note" data-testid="store-card-note">
            {cardMode === "test" ? <p className="notice-card"><strong>Test mode.</strong> No real money moves and real cards are refused.</p> : null}
            <p className="subtle"><Lock size={14} aria-hidden="true" /> You pay on Stripe's secure page with a card, Apple Pay or Google Pay. The money goes straight to {data.store.name}. This page never sees your card.</p>
            {otherWays ? <button className="icon-btn" type="button" disabled={busy} onClick={() => void placeOrder(true)}>Pay another way</button> : null}
          </div> : null}
        </form> : null}
        </>}
      </>}
      {!order && orderMode.mode !== "menu" && !paused && itemCount > 0 ? <a className="store-cart-bar" href="#store-cart" data-testid="store-cart-bar">View cart · {itemCount} {itemCount === 1 ? "item" : "items"} · {formatMoney(total, currency)}</a> : null}
      {!order ? <StoreInfo website={website} storeName={data.store.name} /> : null}
      {(() => { const shownProfile = profile ? dedupeProfile(profile, website ?? emptyWebsite) : null; return shownProfile && profileHasContent(shownProfile) ? <section className="store-about" data-testid="store-about" aria-label={`About ${data.store.name}`}>
        {shownProfile.about ? <><h2>About us</h2><p className="store-about-text">{shownProfile.about}</p></> : null}
        {mailtoHref(shownProfile.contactEmail) || telHref(shownProfile.contactPhone) || socialHref(shownProfile.socialUrl) ? <ul className="store-contact-list">
          {mailtoHref(shownProfile.contactEmail) ? <li>Email <a href={mailtoHref(shownProfile.contactEmail)}>{shownProfile.contactEmail}</a></li> : null}
          {telHref(shownProfile.contactPhone) ? <li>Phone <a href={telHref(shownProfile.contactPhone)}>{shownProfile.contactPhone}</a></li> : null}
          {socialHref(shownProfile.socialUrl) ? <li><a href={socialHref(shownProfile.socialUrl)} target="_blank" rel="noopener noreferrer">Find us online</a></li> : null}
        </ul> : null}
      </section> : null; })()}
      {openProduct && !order ? <StoreProductDialog key={openProduct.id} product={openProduct} currency={currency} onClose={closeProductView} onAdd={add} viewOnly={orderMode.mode === "menu" || paused} related={relatedProducts(openProduct, data.products)} onOpen={openProductView} /> : null}
      <div className="store-toast" role="status" aria-live="polite" data-testid="store-toast">{toast}</div>
      <StoreCredit />
    </section></main>
  );
}
