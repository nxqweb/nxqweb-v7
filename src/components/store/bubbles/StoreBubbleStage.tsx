import { productImages, productInStock, type StoreProduct } from "../../../lib/storeCatalog";
import { bubbleSeed } from "../../../lib/bubblePhoto";
import { StoreBubble } from "./StoreBubble";

const spots = 4; // small bubbles around the big one

// The opening of a "bubbles" store: the shop's logo inside one big glowing bubble, with a few of its own products drifting around it. It is complete without a single product:
// the small bubbles then hold a candle flame. The small ones are a shortcut for the eye; every product is a normal button in the grid below, so keyboards and screen readers skip them.
export function StoreBubbleStage({ logo, products, tagline, action, onOpen }: { logo: string | null; products: StoreProduct[]; tagline: string; action: string | null; onOpen: (product: StoreProduct) => void }) {
  const shown = [...products].sort((a, b) => Number(productImages(b).length > 0) - Number(productImages(a).length > 0)).slice(0, spots);
  return (
    <section className="store-stage" aria-label="Welcome" data-testid="store-stage">
      <div className="store-stage-sky">
        <StoreBubble className="store-stage-main" src={logo} logo seed={0.37} />
        {Array.from({ length: spots }, (_, i) => {
          const product = shown[i];
          return product
            ? <button key={i} type="button" className="store-stage-small" data-spot={i} tabIndex={-1} aria-hidden="true" onClick={() => onOpen(product)}><StoreBubble src={productImages(product)[0] ?? null} seed={bubbleSeed(product.id) + 0.4} dim={!productInStock(product)} /></button>
            : <span key={i} className="store-stage-small" data-spot={i}><StoreBubble src={null} seed={0.2 + i * 0.23} /></span>;
        })}
      </div>
      <div className="store-stage-copy">
        <p className="store-stage-text">{tagline}</p>
        {action ? <a className="wide-btn store-hero-cta" href="#products">{action}</a> : null}
      </div>
    </section>
  );
}

// The shelf of a shop that has no products yet: lit bubbles already in place, so the first product only has to float into one.
export function StoreBubbleShelf() {
  return (
    <div className="store-shelf" data-testid="store-shelf">
      <div className="store-shelf-row" aria-hidden="true">{[0.11, 0.48, 0.83].map((seed) => <StoreBubble key={seed} src={null} seed={seed} />)}</div>
      <div className="store-shelf-note"><p>New products are on the way. Please check back soon.</p></div>
    </div>
  );
}
