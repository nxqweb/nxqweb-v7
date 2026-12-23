import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, Check, Merge, Mic, Plus, Save, Sparkles, Square, Trash2 } from "lucide-react";
import { addSpoken, dictationSupport, startDictation, type Dictation, type DictationProblem } from "../lib/dictation";
import { countIsMissing, emptyTalkedProduct, joinProducts, maxTalkLength, maxTalkProducts, missingFrom, productsFromTalk, type TalkedProduct } from "../lib/productTalk";
import type { SmartSorter } from "../lib/talkSorter";
import { sameName, saveTalkedProduct, type TalkCategory, type TalkGateway } from "../lib/talkToAdd";
import "../styles/product-talk.css";

// One big box: say or type everything about one or many products, check the drafts, save, add photos.
// Nothing reaches the shop from here: every product is saved as a new private draft.

type Card = { key: number; product: TalkedProduct; savedId: string; note: string; error: string; edited?: boolean };
type Props = { gateway: TalkGateway; existingNames: string[]; renderPhotos: (productId: string) => ReactNode; onSaved?: () => void; smartSorter?: SmartSorter | null };

const keptWords = "nxq-talk-products";
const readKept = () => { try { return sessionStorage.getItem(keptWords) ?? ""; } catch { return ""; } };
const keep = (text: string) => { try { if (text) sessionStorage.setItem(keptWords, text); else sessionStorage.removeItem(keptWords); } catch { /* private browsing: the words live on this page only */ } };

const problemWords: Record<DictationProblem, string> = {
  blocked: "The microphone is blocked for this page. Allow it in your browser's address bar, or use the microphone key on your keyboard.",
  no_microphone: "No microphone was found. Plug one in, or type instead.",
  no_internet: "Your browser needs the internet to turn speech into words, and it could not connect. Everything you said so far is in the box. You can also use the microphone key on your keyboard.",
  language: "Your browser cannot write down this language yet. Use the microphone key on your keyboard, or type instead.",
  stopped: "It got quiet, so the microphone switched itself off. Press Start talking to go on.",
};

const amount = (value: string): number | null => { if (!value.trim()) return null; const number = Number(value); return Number.isFinite(number) && number >= 0 ? number : null; };
const count = (value: string): number | null => { const number = amount(value); return number === null ? null : Math.floor(number); };

export function ProductTalkBox({ gateway, existingNames, renderPhotos, onSaved, smartSorter = null }: Props) {
  const [text, setText] = useState(readKept);
  const [hearing, setHearing] = useState("");
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const [cards, setCards] = useState<Card[]>([]);
  const [leftover, setLeftover] = useState("");
  const [tooMany, setTooMany] = useState(false);
  const [categories, setCategories] = useState<TalkCategory[]>([]);
  const [saving, setSaving] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [sortNote, setSortNote] = useState("");
  const [photosFor, setPhotosFor] = useState("");
  const dictation = useRef<Dictation | null>(null);
  const nextKey = useRef(1);
  const reviewTitle = useRef<HTMLHeadingElement | null>(null);
  const [support] = useState(() => dictationSupport(window as never));

  useEffect(() => { let here = true; void gateway.categories().then((list) => { if (here) setCategories(list); }).catch(() => undefined); return () => { here = false; }; }, [gateway]);
  useEffect(() => () => dictation.current?.stop(), []);
  useEffect(() => keep(text), [text]);

  const saved = cards.filter((card) => card.savedId);
  const open = cards.filter((card) => !card.savedId);
  const ready = open.filter((card) => missingFrom(card.product).length === 0);

  function talk() {
    if (listening) { dictation.current?.stop(); return; }
    if (!support.maker) return;
    setProblem("");
    setListening(true);
    dictation.current = startDictation(support.maker, {
      onText: (words) => setText((current) => addSpoken(current, words).slice(0, maxTalkLength)),
      onHearing: setHearing,
      onStop: (why) => { setListening(false); if (why) setProblem(problemWords[why]); },
    }, { lang: navigator.language, android: /android/i.test(navigator.userAgent) });
  }

  async function makeDrafts() {
    if (sorting) return;
    if (open.some((card) => card.edited) && !window.confirm("Make the drafts again from your words? The changes you typed into the drafts below will be lost. Saved products stay.")) return;
    let result = productsFromTalk(text);
    if (!result.products.length) { setProblem("Say or type something about your product first."); return; }
    setProblem("");
    setSortNote("");
    if (smartSorter) {
      setSorting(true);
      const smart = await smartSorter(text).catch(() => ({ result: null, note: "" }));
      setSorting(false);
      if (smart.result) result = smart.result;
      setSortNote(smart.note);
    }
    setLeftover(result.leftover);
    setTooMany(result.tooMany);
    setCards((current) => [...current.filter((card) => card.savedId), ...result.products.map((product) => ({ key: nextKey.current++, product, savedId: "", note: "", error: "" }))]);
    window.setTimeout(() => reviewTitle.current?.focus(), 0);
  }

  const change = (key: number, patch: Partial<TalkedProduct>) => setCards((current) => current.map((card) => (card.key === key ? { ...card, error: "", edited: true, product: { ...card.product, ...patch } } : card)));
  const remove = (key: number) => setCards((current) => current.filter((card) => card.key !== key));
  function joinWithAbove(key: number) {
    setCards((current) => {
      const at = current.findIndex((card) => card.key === key);
      if (at < 1 || current[at - 1].savedId) return current;
      return current.flatMap((card, index) => (index === at - 1 ? [{ ...card, edited: true, product: joinProducts(card.product, current[at].product) }] : index === at ? [] : [card]));
    });
  }

  async function saveAll() {
    if (saving || !ready.length) return;
    setSaving(true);
    let known = categories;
    let firstId = "";
    let left = open.length;
    for (const card of ready) {
      const result = await saveTalkedProduct(gateway, card.product, known);
      if ("error" in result) { setCards((current) => current.map((item) => (item.key === card.key ? { ...item, error: result.error } : item))); continue; }
      known = result.categories;
      firstId = firstId || result.id;
      left -= 1;
      setCards((current) => current.map((item) => (item.key === card.key ? { ...item, savedId: result.id, note: result.note, error: "" } : item)));
    }
    setCategories(known);
    setSaving(false);
    if (firstId) { setPhotosFor((current) => current || firstId); onSaved?.(); }
    if (left === 0) { setText(""); setLeftover(""); setTooMany(false); }
  }

  return (
    <section className="panel panel-wide product-talk" data-testid="product-talk">
      <div className="panel-title">
        <Mic size={20} />
        <div>
          <h2>Tell us about your products</h2>
          <p className="subtle">Talk or type like you would to a friend. One product or a whole list, we sort it into drafts for you to check.</p>
        </div>
      </div>

      <label className="auth-label" htmlFor="product-talk-words"><span>Everything you want to say</span></label>
      <textarea id="product-talk-words" className="auth-input product-talk-words" rows={8} maxLength={maxTalkLength} value={text} disabled={saving || sorting} onChange={(event) => setText(event.target.value)}
        placeholder={"Product one is a vanilla candle. It's 20 dollars and I have 15 of them. It burns for about 40 hours.\n\nProduct two is a lavender soap bar, 6 dollars, 30 in stock."} />
      <p className="product-talk-hearing" aria-live="polite">{listening ? hearing || "Listening..." : ""}</p>

      <div className="product-talk-actions">
        {support.state === "ready" ? (
          <button className={`icon-btn product-talk-mic${listening ? " is-on" : ""}`} type="button" aria-pressed={listening} disabled={saving || sorting} onClick={talk}>
            {listening ? <><Square size={18} /> Stop talking</> : <><Mic size={18} /> Start talking</>}
          </button>
        ) : null}
        <button className="wide-btn" type="button" disabled={saving || sorting || listening || !text.trim()} onClick={() => void makeDrafts()}><Sparkles size={16} /> {sorting ? "Sorting your words..." : "Make my drafts"}</button>
      </div>
      {problem ? <div className="auth-error" role="alert">{problem}</div> : null}
      {support.state === "ready"
        ? <p className="subtle product-talk-hint">Say "product one", "product two" and so on. We never receive or keep the sound, only the words. Your browser may send the sound to its maker, such as Google or Apple, to write it down.</p>
        : <p className="subtle product-talk-hint">Want to talk instead of type? Tap in the box, then press the microphone key on your phone's keyboard. On a Windows computer press the Windows key and H. Say "product one", "product two" and so on.</p>}

      {smartSorter ? <p className="subtle product-talk-hint">An AI service sorts your words into products. It gets the words only, so leave out anything private.</p> : null}

      {cards.length > 0 ? (
        <div className="product-talk-review">
          <h3 ref={reviewTitle} tabIndex={-1}>{open.length ? `Check ${open.length === 1 ? "this draft" : `these ${open.length} drafts`}` : "All saved"}</h3>
          {open.length ? <p className="subtle">We only filled in what you said. Empty boxes are things we did not hear.</p> : null}
          {sortNote ? <p className="product-talk-ask" role="status">{sortNote}</p> : null}
          {tooMany ? <div className="notice-card">That was more than {maxTalkProducts} products. Here are the first {maxTalkProducts}, the rest is written below.</div> : null}
          {leftover ? <div className="notice-card" data-testid="talk-leftover"><strong>We did not use this part:</strong> {leftover}</div> : null}

          {open.map((card) => {
            const { key, product } = card;
            const missing = missingFrom(product);
            const at = cards.indexOf(card);
            const id = (field: string) => `talk-${key}-${field}`;
            const repeated = product.name.trim() && existingNames.some((name) => sameName(name, product.name));
            return (
              <article className="product-talk-card" key={key} data-testid="talk-draft" aria-label={product.name || "Product without a name"}>
                <div className="product-talk-main">
                  <label htmlFor={id("name")}><span>Name</span><input id={id("name")} className="auth-input" maxLength={120} disabled={saving} value={product.name} onChange={(event) => change(key, { name: event.target.value })} /></label>
                  <label htmlFor={id("price")}><span>Price in dollars</span><input id={id("price")} className="auth-input" type="number" inputMode="decimal" min="0" step="0.01" disabled={saving} value={product.price ?? ""} onChange={(event) => change(key, { price: amount(event.target.value), severalPrices: false, offerPrice: false })} /></label>
                  {product.options.length ? null : <label htmlFor={id("count")}><span>How many you have</span><input id={id("count")} className="auth-input" type="number" inputMode="numeric" min="0" step="1" disabled={saving} value={product.quantity ?? ""} onChange={(event) => change(key, { quantity: count(event.target.value) })} /></label>}
                </div>
                {missing.length ? <p className="product-talk-ask" role="status">Still needs {missing.join(" and ")} before it can be saved.</p> : null}
                {product.severalPrices ? <p className="product-talk-ask">We heard more than one price. Is ${product.price?.toFixed(2)} the right one? If these are several products, say "product one" and "product two", or start each one on a new line.</p> : null}
                {product.offerPrice && product.price !== null ? <p className="product-talk-ask" data-testid="talk-offer-price">You said a price for several together. Type the price of one, or keep ${product.price.toFixed(2)} if you only sell them as a set.</p> : null}
                {countIsMissing(product) && product.productType === "physical" ? <p className="product-talk-ask">We did not hear how many you have. Left empty, it shows as sold out.</p> : null}
                {repeated ? <p className="product-talk-ask">You already have a product with this name. Saving makes a second one.</p> : null}

                {product.options.length ? (
                  <fieldset className="product-talk-options">
                    <legend>Choices</legend>
                    {product.options.map((option, index) => {
                      const set = (patch: Partial<typeof option>) => change(key, { options: product.options.map((item, i) => (i === index ? { ...item, ...patch } : item)) });
                      return (
                        <div key={index}>
                          <label><small>Choice</small><input className="auth-input" aria-label={`Choice ${index + 1} name`} disabled={saving} value={option.title} onChange={(event) => set({ title: event.target.value })} /></label>
                          <label><small>Price</small><input className="auth-input" aria-label={`Choice ${index + 1} price`} type="number" inputMode="decimal" min="0" step="0.01" placeholder={product.price === null ? "Price" : `$${product.price.toFixed(2)}`} disabled={saving} value={option.price ?? ""} onChange={(event) => set({ price: amount(event.target.value) })} /></label>
                          <label><small>How many</small><input className="auth-input" aria-label={`Choice ${index + 1}, how many you have`} type="number" inputMode="numeric" min="0" step="1" disabled={saving} value={option.quantity ?? ""} onChange={(event) => set({ quantity: count(event.target.value) })} /></label>
                          <button className="icon-btn" type="button" aria-label={`Remove choice ${option.title || index + 1}`} disabled={saving} onClick={() => change(key, { options: product.options.filter((_, i) => i !== index) })}><Trash2 size={15} /></button>
                        </div>
                      );
                    })}
                  </fieldset>
                ) : null}

                <label htmlFor={id("words")}><span>Description</span><textarea id={id("words")} className="auth-input" rows={3} maxLength={4000} disabled={saving} value={product.description} onChange={(event) => change(key, { description: event.target.value })} /></label>
                <details className="product-talk-more">
                  <summary>More details{product.category || product.facts.length || product.compareAt !== null ? " (we filled some in)" : ""}</summary>
                  <div className="product-talk-main">
                    <label htmlFor={id("category")}><span>Category</span><input id={id("category")} className="auth-input" list="product-talk-categories" maxLength={60} disabled={saving} value={product.category} onChange={(event) => change(key, { category: event.target.value })} />{product.category.trim() && !categories.some((item) => sameName(item.name, product.category)) ? <small>New category, we make it when you save.</small> : null}</label>
                    <label htmlFor={id("was")}><span>Old price, shows a sale</span><input id={id("was")} className="auth-input" type="number" inputMode="decimal" min="0" step="0.01" disabled={saving} value={product.compareAt ?? ""} onChange={(event) => change(key, { compareAt: amount(event.target.value) })} /></label>
                    <label htmlFor={id("type")}><span>What kind of product</span><select id={id("type")} className="auth-input" disabled={saving} value={product.productType} onChange={(event) => change(key, { productType: event.target.value as TalkedProduct["productType"] })}><option value="physical">A physical item</option><option value="digital">A download</option><option value="service">A service</option></select></label>
                  </div>
                  <label htmlFor={id("short")}><span>Short line under the name</span><input id={id("short")} className="auth-input" maxLength={160} disabled={saving} value={product.shortDescription} onChange={(event) => change(key, { shortDescription: event.target.value })} /></label>
                  {product.facts.map((fact, index) => (
                    <div className="product-talk-fact" key={index}>
                      <input className="auth-input" aria-label={`Fact ${index + 1} name`} disabled={saving} value={fact.label} onChange={(event) => change(key, { facts: product.facts.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)) })} />
                      <input className="auth-input" aria-label={`Fact ${index + 1}`} disabled={saving} value={fact.value} onChange={(event) => change(key, { facts: product.facts.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)) })} />
                      <button className="icon-btn" type="button" aria-label={`Remove fact ${fact.label || index + 1}`} disabled={saving} onClick={() => change(key, { facts: product.facts.filter((_, i) => i !== index) })}><Trash2 size={15} /></button>
                    </div>
                  ))}
                </details>

                {card.error ? <div className="auth-error" role="alert">{card.error}</div> : null}
                <div className="product-talk-card-actions">
                  {at > 0 && !cards[at - 1].savedId ? <button className="icon-btn" type="button" disabled={saving} onClick={() => joinWithAbove(key)}><Merge size={15} /> Same product as above</button> : null}
                  <button className="icon-btn" type="button" disabled={saving} onClick={() => remove(key)}><Trash2 size={15} /> Remove this draft</button>
                </div>
              </article>
            );
          })}
          <datalist id="product-talk-categories">{categories.map((item) => <option key={item.id} value={item.name} />)}</datalist>

          {open.length ? (
            <div className="product-talk-actions">
              <button className="icon-btn" type="button" disabled={saving} onClick={() => setCards((current) => [...current, { key: nextKey.current++, product: { ...emptyTalkedProduct }, savedId: "", note: "", error: "", edited: true }])}><Plus size={15} /> Add an empty draft</button>
              <button className="wide-btn" type="button" disabled={saving || !ready.length} onClick={() => void saveAll()}><Save size={16} /> {saving ? "Saving..." : ready.length === open.length ? `Save ${open.length === 1 ? "this draft" : `all ${open.length} drafts`}` : `Save the ${ready.length} that ${ready.length === 1 ? "is" : "are"} ready`}</button>
            </div>
          ) : null}

          {saved.length ? (
            <div className="product-talk-saved" data-testid="talk-saved">
              <h3><Camera size={18} /> Now add photos</h3>
              <p className="subtle">These are private drafts. Customers see a product only after you press Make visible on the <a href="/client/commerce/live">Live store page</a>.</p>
              {saved.map((card) => (
                <div key={card.key}>
                  <button className="icon-btn product-talk-photo" type="button" aria-expanded={photosFor === card.savedId} onClick={() => setPhotosFor((current) => (current === card.savedId ? "" : card.savedId))}><Check size={16} /> <span>{card.product.name}</span> <em>{photosFor === card.savedId ? "Hide photos" : "Add photos"}</em></button>
                  {card.note ? <p className="product-talk-ask">{card.note}</p> : null}
                  {photosFor === card.savedId ? renderPhotos(card.savedId) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
