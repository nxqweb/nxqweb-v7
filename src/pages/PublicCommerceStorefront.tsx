import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, Search, Share2, ShoppingCart, Store, MessageSquareText } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../lib/supabaseClient";
import { safePaymentUrl } from "../lib/safeUrl";
import { orderPaymentHref } from "../lib/paymentLinks";
import { fetchShopperProfile, saveShopperProfile } from "../lib/shopperApi";
import { storeLookFromRow, type StoreBranding } from "../lib/storeBranding";
import { buildEmailOrder, emailOrderLink, onlineMode, orderModeFromRow, type OrderMode } from "../lib/emailOrder";
import { storeDesignFor, type StoreDesign } from "../lib/storeDesigns";
import { StoreBubbleSky } from "../components/store/bubbles/StoreBubbleSky";
import { StoreBubbleShelf, StoreBubbleStage } from "../components/store/bubbles/StoreBubbleStage";
import { StoreCredit } from "../components/StoreCredit";
import { StoreProductCard } from "../components/store/StoreProductCard";
import { StoreProductDialog } from "../components/store/StoreProductDialog";
import { StoreFilterBar } from "../components/store/StoreFilterBar";
import { StoreSearchBox } from "../components/store/StoreSearchBox";
import { StoreSkeleton } from "../components/store/StoreSkeleton";
import { StoreCartDrawer } from "../components/store/StoreCartDrawer";
import { StoreCheckout } from "../components/store/StoreCheckout";
import { StoreThankYou, type Bought } from "../components/store/StoreThankYou";
import { checkoutPath, checkoutProblems, composeAddress, emptyAddress, firstName, keptDetailsKey, listWays, problemOrder, restoreDetails, serializeDetails, viewFromPath, type AddressParts, type CheckoutProblem, type CheckoutProblems, type StoreView } from "../lib/storeCheckout";
import { cardModeFrom } from "../lib/storeCard";
import { useStoreCard } from "../lib/useStoreCard";
import { activeFilterCount, findProducts, filtersFromSearch, filtersToSearch, minProductsForFilters, noFilters, productsPerPage, relatedProducts, requestLabel, type StoreFilters } from "../lib/storeFilters";
import { mailtoHref, metaDescription, profileFromRow, profileHasContent, socialHref, telHref, type StoreProfile } from "../lib/storeProfile";
import { dedupeProfile, emptyWebsite, websiteFromRow, websiteHasInfo, websiteHasTop, type StoreWebsite } from "../lib/storeWebsiteContent";
import { StoreAnnouncement, StoreInfo, StoreMessageAndVerse } from "../components/StoreWebsiteSections";
import { TicketAsked, TicketTimes } from "../components/store/TicketTimes";
import { checkBookingRequest } from "../lib/bookingForm";
import { orderNote, type TicketTime } from "../lib/siteTicket";
import { useSiteTicket } from "../lib/useSiteTicket";
import { readStoreProducts, shelfFrom, withFresh, type StoreShelf } from "../lib/storeShelf";
import { useStoreShelf } from "../lib/useStoreShelf";
import { innerPath, shownPath, siteBookingPage, sitePlace } from "../lib/sitePlace";
import { mergeCheckoutAutofill, normalizeProfileInput, profileToCheckoutFields, shopperAccountPath, type ShopperProfileRow } from "../lib/shopperAccount";
import {
  addLine, cartCount, cartNeedsShipping, cartOptionIds, cartStorageKey, cartTotal, changeLine, firstSentence, formatMoney, friendlyCheckoutError, isStockRefusal, newCheckoutKey, productHash, refitCart, restoreCart, serializeCart, slugFromHash,
  type CartLine, type StoreProduct, type StoreVariant,
} from "../lib/storeCatalog";
import { recentOrderKey, recentOrderMinutesLeft, restoreRecentOrder, serializeRecentOrder, type RecentOrder } from "../lib/recentOrder";
import { cutoutLogo } from "../lib/logoCutout";
import { checkPublicForm, withFormPass } from "../lib/formGuard";
import { accentFromLogoUrl, autoLookVars } from "../lib/logoPalette";
import { noShipping, shippingFor, shippingHint, shippingRuleActive, shippingRuleFromRow, type DeliveryMethod, type ShippingRule } from "../lib/storeShipping";

type StoreData = { store: { name: string; slug: string; currency: string; stripe_payment_link?: string | null; paypal_url?: string | null; venmo_url?: string | null; payment_note?: string | null; card_checkout?: unknown }; products: StoreProduct[]; shelf?: StoreShelf | null };
type OrderResult = { order_number: string; total: number; currency: string; subtotal?: number; shipping_total?: number; delivery_method?: string; stripe_payment_link?: string | null; paypal_url?: string | null; venmo_url?: string | null; payment_note?: string | null };

const readKeptDetails = (slug: string) => { try { return restoreDetails(window.sessionStorage.getItem(keptDetailsKey(slug)), Date.now()); } catch { return null; } };

export function PublicCommerceStorefront() {
  const slug = innerPath(window.location.pathname).split("/").filter(Boolean)[1] || "";
  const [data, setData] = useState<StoreData | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);
  // The key for this checkout attempt. It stays the same for a retry of the same cart and is dropped when the cart changes or an order goes through.
  const checkoutKeyRef = useRef("");
  // On a client's website with a booking page the cart is one ticket: these are the times on it. Everywhere else it is always empty.
  const ticket = useSiteTicket();
  const times = ticket.ticket.times;
  const [askedFor, setAskedFor] = useState<TicketTime[]>([]); // the times that went out with the finished checkout, for the last page
  const [requestSent, setRequestSent] = useState(false); // a ticket with only times on it was sent
  useEffect(() => { checkoutKeyRef.current = ""; }, [cart, ticket.signature]);
  // The shop and its checkout are two addresses of the same page, so the cart and the typed details simply stay.
  const [view, setView] = useState<StoreView>(() => viewFromPath(window.location.pathname));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [kept] = useState(() => readKeptDetails(slug)); // typed before a refresh or before the trip to the card page
  const [form, setForm] = useState({ name: kept?.name ?? "", email: kept?.email ?? "", phone: kept?.phone ?? "", address: "" }); // address: the one saved in the shopper's account
  const [place, setPlace] = useState<AddressParts>(kept?.place ?? emptyAddress); // the address typed here
  const [changingAddress, setChangingAddress] = useState(kept?.changingAddress ?? false);
  const [fieldErrors, setFieldErrors] = useState<CheckoutProblems>({});
  const [accountsEnabled, setAccountsEnabled] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [saveToAccount, setSaveToAccount] = useState(true);
  const [note, setNote] = useState(kept?.note ?? "");
  const [order, setOrder] = useState<OrderResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Card checkout: the store says whether it is on; the shopper pays on Stripe's page and comes back here.
  const card = useStoreCard(slug, () => setBusy(false));
  const { paid: cardPaid, reset: resetCard } = card;
  const [bought, setBought] = useState<Bought | null>(null);
  const [thanksClosed, setThanksClosed] = useState(false);
  const basketNow = useRef<{ cents: number; bought: Bought } | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // The order button sits far below the top banner on a phone: bring a failure into view so a shopper who tapped it can see why nothing happened.
  // When a box is the problem, the cursor already goes to that box.
  useEffect(() => { if (error && Object.values(fieldErrors).every((text) => !text)) errorRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [error]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new message moves the page
  const [profile, setProfile] = useState<StoreProfile | null>(null);
  const [customRequestsOpen, setCustomRequestsOpen] = useState(false);
  const [branding, setBranding] = useState<StoreBranding | null>(null); // this shop's own colors and logo (owner-set, migration 286)
  const [design, setDesign] = useState<StoreDesign | null>(null); // a design made for this one shop (src/lib/storeDesigns.ts)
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
  const addressTimer = useRef(0);
  function changeFilters(next: StoreFilters) {
    setFilters(next);
    setPages(1);
    // Typing fast must not flood the address bar: Safari stops a page that changes it too often.
    window.clearTimeout(addressTimer.current);
    const page = window.location.pathname;
    addressTimer.current = window.setTimeout(() => { if (window.location.pathname === page) window.history.replaceState(null, "", `${page}${filtersToSearch(next, window.location.search)}${window.location.hash}`); }, 350);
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
  const [deliveryChoice, setDeliveryChoice] = useState<DeliveryMethod>(kept?.delivery ?? "ship");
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
  const waiting = needsShipping && delivery === "pickup" && Boolean(ticket.ticket.waitAt); // the order waits at one of the appointments
  const typingAddress = changingAddress || !form.address;
  const shipTo = addressNeeded ? (typingAddress ? composeAddress(place) : form.address) : "";
  useEffect(() => { basketNow.current = { cents: Math.round((total + shippingFee) * 100), bought: { name: firstName(form.name), lines: cart, address: shipTo, pickup: needsShipping && delivery === "pickup", waitAt: ticket.ticket.waitAt } }; });
  // Below the line that keeps basketNow fresh on purpose: it must read this render's cart.
  useEffect(() => {
    if (cardPaid && cartReady) { setCart([]); finishTicket(); forgetDetails(); window.scrollTo?.({ top: 0 });
      // The cart is only shown as "what you ordered" when it adds up to exactly what was paid (another tab may have changed it).
      setBought(basketNow.current?.cents === Math.round(cardPaid.total * 100) ? basketNow.current.bought : null); }
  }, [cardPaid, cartReady]); // eslint-disable-line react-hooks/exhaustive-deps -- runs once per confirmed payment
  // A store with many products starts with the first ones; the rest comes when a shopper searches, filters, sorts or wants to see more (src/lib/storeShelf.ts).
  const shelf = useStoreShelf(slug, data?.products, data?.shelf ?? null, openSlug);
  const { products, listed: openProduct, load: loadShelf } = shelf;
  const related = useMemo(() => (openProduct ? relatedProducts(openProduct, products) : []), [openProduct, products]);
  const everythingNeeded = !shelf.complete && (activeFilterCount(filters) > 0 || filters.sort !== "featured" || pages * productsPerPage > products.length);
  useEffect(() => { if (everythingNeeded) void loadShelf(); }, [everythingNeeded, loadShelf]);
  const filterBar = products.length >= minProductsForFilters || (products.length > 0 && activeFilterCount(filters) > 0); // a shared link with a filter in it can always be cleared
  const wantedFilters = filterBar || branding?.logo ? filters : noFilters;
  const calmFilters = useDeferredValue(wantedFilters); // typing stays quick in a store with thousands of products
  const usedFilters = shelf.total > 200 ? calmFilters : wantedFilters;
  // Search, categories, filters and sorting work on the products already on the page (no server call, nothing is stored).
  const results = useMemo(() => findProducts(products, usedFilters), [products, usedFilters]);

  const cardMode = orderMode.mode === "online" ? cardModeFrom(data?.store.card_checkout) : "off";
  const otherWays = data ? listWays([safePaymentUrl("paypal", data.store.paypal_url) ? "PayPal" : "", safePaymentUrl("venmo", data.store.venmo_url) ? "Venmo" : "", safePaymentUrl("stripe", data.store.stripe_payment_link) ? "a payment link" : ""].filter(Boolean)) : "";
  // An online store with no way left to pay (Stripe paused its cards and it has no payment link) says so before anyone fills in a form.
  const cannotPay = Boolean(data) && orderMode.mode === "online" && cardMode === "off" && !otherWays;
  const closed = paused || cannotPay;
  // A changed cart, address or delivery choice is a new checkout, so an earlier card page can never be reused for it.
  useEffect(() => { resetCard(); }, [resetCard, cart, form, place, changingAddress, note, delivery, ticket.signature]);

  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return; // nothing is remembered until the shopper types something
    try { window.sessionStorage.setItem(keptDetailsKey(slug), serializeDetails({ name: form.name, email: form.email, phone: form.phone, note, place, changingAddress, delivery: deliveryChoice }, Date.now())); } catch { /* private browsing: the details are typed again after a refresh */ }
  }, [slug, form.name, form.email, form.phone, note, place, changingAddress, deliveryChoice]);
  function forgetDetails() {
    typed.current = false;
    try { window.sessionStorage.removeItem(keptDetailsKey(slug)); } catch { /* nothing stored */ }
  }

  function finishTicket() {
    setAskedFor(times.filter((time) => time.code));
    ticket.clear();
  }
  // Asks for the times first, so a time that was just taken is known before anybody pays. True when there is nothing in the way of going on.
  async function askForTimes(lines: CartLine[]): Promise<{ ok: boolean; note: string; times: TicketTime[] }> {
    if (times.length === 0) return { ok: true, note, times };
    if (times.some((time) => !time.code)) {
      const problems = checkBookingRequest({ serviceKey: times[0].serviceKey, startIso: times[0].startIso, ...form, notes: note });
      const problem = Object.values(problems)[0];
      if (problem) { setError(problem); return { ok: false, note, times }; }
    }
    const sent = await ticket.send({ name: form.name, email: form.email, phone: form.phone, note }, lines.map((line) => ({ name: line.product.name, quantity: line.quantity })), waiting);
    if (sent.problem) { setError(`${sent.problem} Nothing was charged. You can take it off your ticket and pick another time on the booking page.`); return { ok: false, note, times }; }
    return { ok: true, note: orderNote(sent.ticket, waiting, note), times: sent.ticket.times };
  }
  async function sendOnlyTimes() {
    if (!detailsComplete(false)) return;
    setBusy(true); setError("");
    const asked = await askForTimes([]);
    setBusy(false);
    if (!asked.ok) return;
    setAskedFor(asked.times); // from the answer: this render still has the times without their codes
    ticket.clear();
    forgetDetails();
    setRequestSent(true);
    goTo("shop");
  }

  function goTo(next: StoreView, replace = false) {
    window.history[replace ? "replaceState" : "pushState"](null, "", next === "checkout" ? checkoutPath(slug) : `${shownPath(`/store/${slug}`)}${filtersToSearch(filters, "")}`);
    setError("");
    setToast("");
    setView(next);
    window.scrollTo?.({ top: 0 });
  }
  useEffect(() => {
    const onMove = () => { setDrawerOpen(false); setView(viewFromPath(window.location.pathname)); };
    window.addEventListener("popstate", onMove);
    return () => window.removeEventListener("popstate", onMove);
  }, []);
  // Back from the card page without paying: straight to the checkout, with everything still filled in.
  const broughtBack = useRef(false);
  useEffect(() => {
    if (!card.left) { broughtBack.current = false; return; }
    if (!cartReady || broughtBack.current) return;
    broughtBack.current = true;
    if (cart.length > 0 && viewFromPath(window.location.pathname) === "shop") goTo("checkout", true);
  }, [card.left, cartReady]); // eslint-disable-line react-hooks/exhaustive-deps -- once per return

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
    else setData({ ...(result.data as StoreData), shelf: shelfFrom(result.data) });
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
      if (!result.error) { setBranding(storeLookFromRow(result.data)); setDesign(storeDesignFor(result.data)); }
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

  // Takes the customer straight to the first box that needs attention.
  function detailsComplete(withAddress = addressNeeded): boolean {
    const problems = checkoutProblems(form, typingAddress ? place : null, withAddress);
    setFieldErrors(problems);
    const first = problemOrder.find((key) => problems[key]);
    if (!first) return true;
    setError("Please check the details marked above.");
    window.setTimeout(() => document.getElementById(`field-${first}`)?.focus(), 0);
    return false;
  }

  async function sendEmailOrder() {
    if (cart.length === 0) return;
    if (!detailsComplete()) return;
    setError("");
    setBusy(true);
    const asked = await askForTimes(cart);
    setBusy(false);
    if (!asked.ok) return;
    const built = buildEmailOrder({ storeName: data?.store.name || "the shop", lines: cart, currency: data?.store.currency || "USD", customer: { ...form, address: shipTo }, note: asked.note, needsShipping });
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
    if (times.length > 0) { finishTicket(); setRequestSent(true); } // the last page keeps the codes of the times
    setEmailOrder(null);
    forgetDetails();
    goTo("shop");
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
    document.title = view === "checkout" ? `Checkout | ${name}` : name;
    return () => { document.title = previous; };
  }, [data?.store.name, view]);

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
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(cartStorageKey(slug)); } catch { /* private browsing: start with an empty cart */ }
    const missing = data.shelf ? cartOptionIds(raw).filter((id) => !data.products.some((product) => product.variants.some((variant) => variant.id === id))) : [];
    if (missing.length === 0 || !supabase) { setCart(restoreCart(raw, data.products)); setCartReady(true); return; }
    let live = true;
    const db = supabase;
    void (async () => { // a big store: the products of the cart may not be among the first ones
      const found = await readStoreProducts(db, slug, { variants: missing }) ?? await readStoreProducts(db, slug, { variants: missing }) ?? [];
      if (!live) return;
      const kept = restoreCart(raw, [...data.products, ...found]);
      setCart((now) => now.reduce((cart, line) => addLine(cart, line.product, line.variant, line.quantity).cart, kept)); // with anything added in the meantime
      setCartReady(true);
    })();
    return () => { live = false; };
  }, [data, cartReady, slug]);
  useEffect(() => {
    if (!cartReady) return;
    try { if (cart.length === 0) window.localStorage.removeItem(cartStorageKey(slug)); else window.localStorage.setItem(cartStorageKey(slug), serializeCart(cart)); } catch { /* cosmetic */ }
  }, [cart, cartReady, slug]);

  // An email order built from an older cart would be wrong, so any cart change removes it and the shopper presses the button again.
  useEffect(() => { setEmailOrder(null); }, [cart, ticket.signature]);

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
    showToast(result.capped ? "That is all we have in stock right now." : `Added ${product.name} to your ${ticket.on ? "ticket" : "cart"}.`);
    setDrawerOpen(true);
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
    if (data?.shelf) { // a big store: only the products in the cart are asked for again
      const latest = await shelf.refresh(cart);
      if (!latest) return false;
      const refit = refitCart(cart, latest);
      const asked = new Set(cart.map((line) => line.product.id));
      setData((now) => (now ? { ...now, products: withFresh(now.products, latest, asked) } : now));
      setCart(refit.cart);
      return refit.changed;
    }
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
    const saved = normalizeProfileInput({ fullName: form.name, phone: form.phone, address: shipTo || form.address });
    if (saved.ok) await saveShopperProfile(slug, saved.payload);
  }

  // Pays by card when the store takes cards; byLink is the "pay another way" button (the store's own PayPal, Venmo or Stripe link).
  async function placeOrder(byLink = false) {
    if (!supabase || cart.length === 0) return;
    if (!detailsComplete()) return;
    setBusy(true); setError("");
    const asked = await askForTimes(cart);
    if (!asked.ok) { setBusy(false); return; }
    const items = cart.map((item) => ({ variant_id: item.variant.id, quantity: item.quantity }));
    const customer = {
      name: form.name,
      email: form.email,
      phone: form.phone,
      note: asked.note,
      shipping_address: { address: shipTo },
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
      setAskedFor(asked.times);
      try { window.localStorage.setItem(recentOrderKey(slug), serializeRecentOrder(result.data as OrderResult, Date.now())); } catch { /* the steps stay on screen */ }
      setRecentOrder(null);
      setCart([]);
      ticket.clear();
      setToast("");
      forgetDetails();
      goTo("shop");
      await saveDetailsToAccount();
    }
    setBusy(false);
  }

  const clearProblem = (key: CheckoutProblem) => setFieldErrors((current) => ({ ...current, [key]: undefined }));
  const setField = (key: "name" | "email" | "phone", value: string) => {
    typed.current = true;
    setForm((current) => ({ ...current, [key]: value }));
    if (key !== "phone") clearProblem(key);
  };
  const setPlacePart = (key: keyof AddressParts, value: string) => {
    typed.current = true;
    setPlace((current) => ({ ...current, [key]: value }));
    if (key === "street" || key === "city" || key === "zip") clearProblem(key);
  };

  if (loading) return <StoreSkeleton />;
  if (!data) return <main className="nxq-page store-theme"><section className="portal-shell"><h1>Store unavailable</h1><div className="auth-error" role="alert">{error || "Store unavailable."}</div><p className="subtle">If a shop gave you this link, please check back soon.</p></section></main>;

  const currency = data.store.currency;
  const visibleProducts = results.exact;
  const closeProducts = pages * productsPerPage >= visibleProducts.length ? results.close : []; // guesses come after everything that really matches
  const asked = filters.query.trim();
  // A category or price button can hide what the shopper is asking for; the empty page then offers to look in the whole store.
  const elsewhere = visibleProducts.length + closeProducts.length === 0 && asked ? findProducts(products, { ...noFilters, query: filters.query }) : null;
  const elsewhereCount = elsewhere ? elsewhere.exact.length + elsewhere.close.length : 0;
  const productCard = (product: StoreProduct) => <StoreProductCard key={product.id} product={product} currency={currency} onOpen={openProductView} onAdd={add} viewOnly={orderMode.mode === "menu" || closed} inBubble={design === "bubbles"} />;
  const pageProducts = visibleProducts.slice(0, pages * productsPerPage);
  // A big store before all its products are here: a search must not answer from the first few only.
  const looking = everythingNeeded && (activeFilterCount(filters) > 0 || filters.sort !== "featured");
  const resultCount = shelf.complete || looking ? visibleProducts.length : shelf.total;
  const tryAgain = <button className="wide-btn" type="button" onClick={() => void loadShelf()}>Try again</button>;
  const tagline = profile?.about ? firstSentence(profile.about) : orderMode.mode === "menu" ? "Take a look at our menu." : "Order directly from the shop.";

  const canOrder = orderMode.mode !== "menu" && !closed;
  const thanks = cardPaid && !thanksClosed ? cardPaid : null;
  // Times can still be asked for while the shop itself takes no orders; then only they are on the ticket.
  const buying = canOrder ? cart : [];
  const onlyTimes = buying.length === 0 && times.length > 0;
  const onTicket = (canOrder ? itemCount : 0) + times.length;
  const checkingOut = view === "checkout" && (canOrder || onlyTimes) && !order && !thanks && !requestSent;
  const browsing = !order && !checkingOut && !thanks && !requestSent;
  const hint = shippingOn ? shippingHint(shippingRule, total, needsShipping, delivery, (amount) => formatMoney(amount, currency)) : "";
  const errorBox = error ? <div className="auth-error" role="alert" ref={errorRef}>{error}</div> : null; // at the checkout it sits right above the pay button
  const infoShown = Boolean(website && websiteHasInfo(website));
  const aboutShown = infoShown || Boolean(profile); // About and Contact are only in the menu when there is something to jump to
  const bubbles = design === "bubbles"; // this design opens with the logo, so what other stores show above the products sits below them
  const customRequestCard = customRequestsOpen && browsing && !closed ? <section className="notice-card" data-testid="custom-request-card" aria-label="Custom orders"><strong>Want something made just for you?</strong><p>Tell the shop what you have in mind. You can add a photo or a link, and the shop replies to say if it can make it.</p><a className="icon-btn" href={shownPath(`/store/request?store=${encodeURIComponent(slug)}`)}><MessageSquareText size={16} /> Request a custom order</a></section> : null;
  const emailPanel = emailOrder ? <section className="panel panel-wide" id="email-order-panel" data-testid="email-order-panel">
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
        </section> : null;

  return (
    <main className="nxq-page store-theme" id="top" data-view={checkingOut ? "checkout" : thanks ? "thanks" : undefined} data-branded={branding ? "true" : undefined} data-auto-look={autoVars ? "true" : undefined} data-showcase={branding?.logo ? "true" : undefined} data-design={design ?? undefined} data-look-font={branding?.serifHeadings ? "serif" : undefined} style={branding ? ({ ...branding.vars, ...(autoVars ?? {}), ...(branding.background ? { "--store-bg-overlay": String(branding.backgroundOverlay) } : {}), ...(logoCut && logoCut.source === branding.logo ? { "--showcase-logo-size": `${logoCut.size}px` } : {}) } as React.CSSProperties) : undefined}>
      {branding?.background ? <div className="store-bg-image" aria-hidden="true"><img src={branding.background} alt="" decoding="async" /></div> : null}
      {bubbles && !branding?.background && !checkingOut && !thanks ? <StoreBubbleSky /> : null}
      {branding?.logo ? <div className="store-bg-logo" aria-hidden="true"><img src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /></div> : null}
      <section className="portal-shell">
      <StoreAnnouncement website={website} />
      <div className="panel-title panel-title-row store-header"><div className="panel-title">{branding?.logo ? <img className="store-logo" src={logoCut && logoCut.source === branding.logo && logoCut.mark ? logoCut.mark : branding.logo} data-mark={logoCut && logoCut.source === branding.logo && logoCut.mark ? "true" : undefined} alt="" width={64} height={64} /> : <Store size={24} />}<div><h1>{data.store.name}</h1><p className="subtle">{orderMode.mode === "menu" ? "Menu · call or email to order" : orderMode.mode === "email" ? "Order by email · the shop replies with how to pay" : cardMode !== "off" ? "Secure checkout · your payment goes straight to this shop" : "Secure order request · payment goes directly to this business"}</p></div></div>{branding?.logo ? <nav className="store-nav" aria-label="Store sections">{sitePlace() ? null : <a href="#top">Home</a>}<a href="#products">Shop</a>{aboutShown ? <><a href="#store-about">About</a><a href="#store-about">Contact</a></> : null}</nav> : null}<div>{branding?.logo ? <button className="icon-btn store-search-btn" type="button" aria-label="Search products" aria-expanded={filterBar ? undefined : searchOpen} onClick={() => { if (filterBar) document.getElementById("store-find")?.focus(); else setSearchOpen((open) => !open); }}><Search size={18} /></button> : null}{accountsEnabled ? <a className="icon-btn" href={shownPath(shopperAccountPath(slug))}>{signedIn || sitePlace() ? "My account" : "Sign in"}</a> : null} <button className="icon-btn" type="button" onClick={() => void shareStore()} aria-label="Share this store"><Share2 size={16} /> Share</button> {browsing && (canOrder || times.length > 0) ? <button className="store-cart-link" type="button" onClick={() => setDrawerOpen(true)} aria-label={`${ticket.on ? "Ticket" : "Cart"}, ${onTicket} ${onTicket === 1 ? "item" : "items"}`}><ShoppingCart size={22} /> <span className="store-cart-count">{onTicket}</span></button> : null}</div></div>
      {branding?.logo && searchOpen && browsing ? <div className="store-search" role="search"><StoreSearchBox id="store-search-input" query={filters.query} onQuery={(query) => changeFilters({ ...filters, query })} onDone={() => document.getElementById("products")?.scrollIntoView({ block: "start" })} autoFocus /></div> : null}
      {checkingOut ? null : errorBox}
      {bubbles ? null : customRequestCard}
      {card.checking ? <section className="notice-card" role="status" data-testid="card-checking"><strong>Checking your payment...</strong><p>This takes a few seconds. Please keep this page open.</p></section> : null}
      {card.left && browsing ? <section className="notice-card" role="status" data-testid="card-left"><p>{card.left}</p>{itemCount > 0 ? <button className="icon-btn" type="button" onClick={() => goTo("checkout")}>Back to checkout</button> : null}</section> : null}
      {card.waiting ? <section className="notice-card" role="status" data-testid="card-waiting"><strong>Your payment is still being confirmed.</strong><p>Please do not pay again. If it went through, Stripe emails you a receipt.</p><button className="icon-btn" type="button" onClick={() => void card.checkAgain()}>Check again</button></section> : null}
      {thanks ? <StoreThankYou times={askedFor} paid={thanks} bought={bought} storeName={data.store.name} pickupNote={shippingRule.pickupNote} onKeepShopping={() => { setThanksClosed(true); goTo("shop"); }} /> : null}
      {requestSent && !checkingOut ? <TicketAsked times={askedFor} businessName={data.store.name} onKeepShopping={() => { setRequestSent(false); goTo("shop"); }} /> : null}
      {browsing && recentOrder ? <section className="notice-card" data-testid="recent-order-card" aria-label="Your recent order">
        <strong>You placed order {recentOrder.order.order_number} for {formatMoney(recentOrder.order.total, recentOrder.order.currency)}.</strong>
        <p>Not paid yet? The shop is holding your items{recentOrder.minutesLeft > 0 ? ` for about ${recentOrder.minutesLeft} more ${recentOrder.minutesLeft === 1 ? "minute" : "minutes"}` : ""}. You do not need to order again.</p>
        <button className="wide-btn" type="button" onClick={() => { setOrder(recentOrder.order); setRecentOrder(null); window.scrollTo?.({ top: 0 }); }}>Show how to pay</button>
        <button className="icon-btn" type="button" onClick={forgetRecentOrder}>I already paid</button>
      </section> : null}
      {browsing && !bubbles ? <StoreMessageAndVerse website={website} /> : null}

      {order ? <section className="store-thanks">
        <CircleCheck className="store-thanks-mark" size={64} strokeWidth={1.5} aria-hidden="true" />
        <h2>Order {order.order_number} created</h2>
        <p>One step left: pay <strong>{formatMoney(order.total, order.currency)}</strong>{Number(order.shipping_total) > 0 ? <> (includes {formatMoney(Number(order.shipping_total), order.currency)} shipping)</> : null}.</p>
        {order.delivery_method === "pickup" ? <p data-testid="store-pickup-note">You chose pickup.{shippingRule.pickupNote ? ` ${shippingRule.pickupNote}` : " The shop will tell you when and where."}</p> : null}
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
        {askedFor.length > 0 ? <><TicketTimes times={askedFor} /><p className="subtle">Keep the code of your time. <a href={siteBookingPage}>Check or cancel it on the booking page.</a></p></> : null}
        <div className="notice-card"><strong>Payment step</strong><p>{order.payment_note || "Include your order number in the payment note."}</p><p>Use order number: <strong>{order.order_number}</strong></p></div>
        <ol className="store-next-steps" data-testid="store-next-steps">
          <li>Pay with a button above and put order number <strong>{order.order_number}</strong> in the payment note.</li>
          <li>Please pay soon: the shop holds your items for 2 hours.</li>
          <li>The shop confirms your payment once it arrives in their account.</li>
          <li>Keep your order number. Use it if you contact the shop about this order.</li>
        </ol>
        <button className="icon-btn" type="button" onClick={() => void copyOrderNumber()}>{orderCopied ? "Order number copied" : "Copy order number"}</button>
        <p className="subtle">The business will confirm the payment after it arrives in their account.</p>
      </section> : thanks || requestSent ? null : checkingOut ? <StoreCheckout
        storeName={data.store.name} currency={currency} cart={buying} subtotal={total}
        shipping={{ on: shippingOn && needsShipping, fee: shippingFee, hint, pickupAllowed: buying.length > 0 && shippingOn && needsShipping && shippingRule.pickupAllowed, pickupNote: shippingRule.pickupNote, delivery }}
        form={form} place={place} typingAddress={typingAddress} addressNeeded={addressNeeded && buying.length > 0} note={note} problems={fieldErrors} error={errorBox}
        notice={<>{card.left ? <p className="notice-card" role="status" data-testid="card-left">{card.left}</p> : null}{emailPanel}</>}
        way={orderMode.mode === "email" ? "email" : cardMode === "test" ? "test-card" : cardMode === "live" ? "card" : "link"} otherWays={otherWays} busy={busy} waiting={card.checking}
        signedIn={signedIn} saveToAccount={saveToAccount} onSaveToAccount={setSaveToAccount}
        onField={setField} onPlace={setPlacePart} onNote={(value) => { typed.current = true; setNote(value); }}
        onDelivery={(value) => { typed.current = true; setDeliveryChoice(value); setFieldErrors({}); }} onChangeAddress={() => { typed.current = true; setChangingAddress(true); }}
        ticket={ticket.on ? { value: ticket.ticket, waiting, onKeepAt: ticket.keep, onRemove: ticket.remove } : undefined}
        onSubmit={() => { if (onlyTimes) void sendOnlyTimes(); else if (orderMode.mode === "email") void sendEmailOrder(); else void placeOrder(); }} onOtherWay={() => void placeOrder(true)}
        onBack={() => goTo("shop")} onEditCart={() => setDrawerOpen(true)}
      /> : <>
        {closed ? <section className="notice-card" role="status" data-testid="store-paused"><strong>{paused ? "This shop is not taking new orders right now." : "This shop cannot take online orders right now."}</strong><p>You can still look around. {paused || !profile || !profileHasContent(profile) ? "Please check back soon." : "Please check back soon, or contact the shop below."}</p></section> : null}
        {bubbles ? <StoreBubbleStage logo={logoCut && logoCut.source === branding?.logo ? logoCut.url : branding?.logo ?? null} products={data.products} tagline={data.products.length > 0 ? tagline : "Our shop is opening soon."} action={data.products.length === 0 ? null : orderMode.mode === "menu" ? "See the menu" : closed ? "Look around" : "Shop now"} onOpen={openProductView} /> : data.products.length > 0 ? <section className="store-hero" aria-label="Welcome" data-testid="store-hero">
          {branding?.logo ? <img className="store-hero-logo" src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /> : null}
          <div className="store-hero-copy">
            {branding?.logo ? <h2 className="store-hero-title">{data.store.name}</h2> : null}
            <p className="store-hero-text">{tagline}</p>
            <a className="wide-btn store-hero-cta" href="#products">{orderMode.mode === "menu" ? "See the menu" : closed ? "Look around" : "Shop now"}</a>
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
        {!bubbles ? <>{branding?.logo && data.products.length === 0 ? <img className="store-opening-logo" src={logoCut && logoCut.source === branding.logo ? logoCut.url : branding.logo} data-cutout={logoCut && logoCut.source === branding.logo ? "true" : undefined} alt="" /> : null}</> : null}
        {filterBar ? <StoreFilterBar choices={shelf.choices} total={shelf.total} looking={looking} onNear={() => void loadShelf()} filters={filters} results={results} currency={currency} viewOnly={orderMode.mode === "menu" || closed} onChange={changeFilters} /> : null}
        <section className="store-product-grid" id="products" aria-label="Products" data-size={data.products.length <= 3 ? "few" : data.products.length > 8 ? "many" : undefined}>
          {data.products.length === 0 && bubbles ? <StoreBubbleShelf />
            : data.products.length === 0 ? <div className="empty-state store-empty"><strong>Our shop is opening soon.</strong><p>New products are on the way. Please check back soon.</p></div>
            : looking ? <div className="empty-state store-empty" role="status" data-testid="store-looking">{shelf.failed ? <><strong>We could not look through the whole store.</strong><p>Please check your connection.</p>{tryAgain}</> : <strong>Looking through all {shelf.total.toLocaleString("en-US")} products...</strong>}</div>
            : visibleProducts.length + closeProducts.length === 0 ? <div className="empty-state store-empty" data-testid="store-search-empty"><strong>{asked ? "Nothing matches that search." : "Nothing matches these filters."}</strong><p>{asked ? "Try a different word, or clear the search." : "Try fewer filters, or show everything."}</p>{elsewhereCount > 0 ? <button className="wide-btn" type="button" onClick={() => changeFilters({ ...noFilters, query: filters.query, sort: filters.sort })}>Look in the whole store ({elsewhereCount})</button> : null}<button className="icon-btn" type="button" onClick={() => changeFilters({ ...noFilters, sort: filters.sort })}>Show all products</button></div>
            : pageProducts.map(productCard)}
          {closeProducts.length > 0 && !looking ? <h3 className="store-close-title" data-testid="store-close-title">{results.relaxed ? `Nothing ${requestLabel(results.request, (value) => formatMoney(value, currency))} right now. These come closest.` : visibleProducts.length > 0 ? "Close to what you asked for" : `Close matches for \u201c${asked}\u201d`}</h3> : null}
          {looking ? null : closeProducts.map(productCard)}
        </section>
        {!looking && pageProducts.length < resultCount ? <div className="store-more"><p className="subtle" role="status">{shelf.failed && everythingNeeded ? "More products could not be loaded." : `Showing ${pageProducts.length} of ${resultCount.toLocaleString("en-US")}`}</p>{shelf.failed && everythingNeeded ? tryAgain : <button className="icon-btn" type="button" disabled={everythingNeeded} onClick={() => setPages((now) => now + 1)}>{everythingNeeded ? "Loading more..." : "Show more products"}</button>}</div> : null}

      </>}
      {bubbles ? <>{customRequestCard}{browsing ? <StoreMessageAndVerse website={website} /> : null}</> : null}
      {browsing && onlyTimes ? <button className="store-cart-bar" type="button" onClick={() => setDrawerOpen(true)} data-testid="store-cart-bar">View ticket · {times.length} {times.length === 1 ? "time" : "times"}</button> : null}
      {browsing && canOrder && itemCount > 0 ? <button className="store-cart-bar" type="button" onClick={() => setDrawerOpen(true)} data-testid="store-cart-bar">View {ticket.on ? "ticket" : "cart"} · {itemCount} {itemCount === 1 ? "item" : "items"}{times.length > 0 ? ` · ${times.length} ${times.length === 1 ? "time" : "times"}` : ""} · {formatMoney(total, currency)}</button> : null}
      {browsing ? <StoreInfo website={website} storeName={data.store.name} /> : null}
      {(() => { const shownProfile = profile ? dedupeProfile(profile, website ?? emptyWebsite) : null; return !checkingOut && !thanks && shownProfile && profileHasContent(shownProfile) ? <section className="store-about" id={infoShown ? undefined : "store-about"} data-testid="store-about" aria-label={`About ${data.store.name}`}>
        {shownProfile.about ? <><h2>About us</h2><p className="store-about-text">{shownProfile.about}</p></> : null}
        {mailtoHref(shownProfile.contactEmail) || telHref(shownProfile.contactPhone) || socialHref(shownProfile.socialUrl) ? <ul className="store-contact-list">
          {mailtoHref(shownProfile.contactEmail) ? <li>Email <a href={mailtoHref(shownProfile.contactEmail)}>{shownProfile.contactEmail}</a></li> : null}
          {telHref(shownProfile.contactPhone) ? <li>Phone <a href={telHref(shownProfile.contactPhone)}>{shownProfile.contactPhone}</a></li> : null}
          {socialHref(shownProfile.socialUrl) ? <li><a href={socialHref(shownProfile.socialUrl)} target="_blank" rel="noopener noreferrer">Find us online</a></li> : null}
        </ul> : null}
      </section> : null; })()}
      {openProduct && browsing ? <StoreProductDialog key={openProduct.id} product={openProduct} currency={currency} onClose={closeProductView} onAdd={add} viewOnly={orderMode.mode === "menu" || closed} related={related} onOpen={openProductView} /> : null}
      <div className="store-toast" role="status" aria-live="polite" data-testid="store-toast">{drawerOpen ? "" : toast}</div>
      {drawerOpen && (canOrder || times.length > 0) && !order && !thanks && !requestSent ? <StoreCartDrawer cart={buying} timeCount={times.length} times={ticket.on ? <TicketTimes times={times} waitAt={waiting ? ticket.ticket.waitAt : ""} waiting="Your order waits for you here." onRemove={ticket.remove} /> : undefined} currency={currency} message={toast} shippingNote={hint} checkoutLabel={checkingOut ? "Back to checkout" : "Checkout"} onQuantity={changeQuantity} onCheckout={() => { if (!checkingOut) goTo("checkout"); }} onClose={() => { setDrawerOpen(false); setToast(""); }} /> : null}
      <StoreCredit />
    </section></main>
  );
}
