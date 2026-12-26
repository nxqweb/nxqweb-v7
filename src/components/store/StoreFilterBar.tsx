import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { formatMoney } from "../../lib/storeCatalog";
import { StoreSearchBox } from "./StoreSearchBox";
import { activeFilterCount, noFilters, rangeLabel, requestLabel, sortLabels, type FilterChoices, type StoreFilters, type StoreResults, type StoreSort } from "../../lib/storeFilters";

// Search, category chips, filters and sorting above the product grid. Everything is a normal button, box or menu, so it works by keyboard and screen reader.
// On a phone the filters fold behind one "Filters" button. A choice that would change nothing in this store is not shown.
// looking: a store with many products is still fetching the rest. onNear: a shopper is about to use this bar, so that can start already.
export function StoreFilterBar({ choices, total, looking, filters, results, currency, viewOnly, onChange, onNear }: {
  choices: FilterChoices; total: number; looking: boolean; onNear: () => void; filters: StoreFilters; results: StoreResults; currency: string; viewOnly: boolean; onChange: (next: StoreFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const set = (change: Partial<StoreFilters>) => onChange({ ...filters, ...change });
  const wholeMoney = (value: number) => formatMoney(value, currency).replace(/[.,]00(?=\D*$)/, "");
  const mainCategories = choices.categories.filter((category) => !category.top);
  const chosen = choices.categories.find((category) => category.slug === filters.category);
  const chosenMain = chosen ? chosen.top || chosen.slug : "";
  const subCategories = chosenMain ? choices.categories.filter((category) => category.top === chosenMain) : [];
  const active = activeFilterCount(filters);
  const inStockChoice = choices.inStock && !viewOnly; // a menu has no stock
  const hasFilters = choices.ranges.length > 0 || choices.onSale || inStockChoice;
  const asked = filters.query.trim();
  const understood = requestLabel(results.request, wholeMoney); // "up to $30", said inside the search
  const folded = Number(Boolean(filters.price)) + Number(filters.inStock) + Number(filters.onSale);

  return (
    <section className="store-filters" aria-label="Find products" data-testid="store-filters" onFocusCapture={onNear} onPointerDownCapture={onNear}>
      <div className="store-filters-top">
        <StoreSearchBox id="store-find" query={filters.query} onQuery={(query) => set({ query })} />
        {hasFilters ? <button type="button" className="icon-btn store-filter-toggle" aria-expanded={open} aria-controls="store-filter-panel" onClick={() => setOpen((now) => !now)}><SlidersHorizontal size={16} /> Filters{folded ? ` (${folded})` : ""}</button> : null}
        <label className="store-sort"><span>Sort by</span>
          <select value={filters.sort} onChange={(event) => set({ sort: event.target.value as StoreSort })}>
            {choices.sorts.map((sort) => <option key={sort} value={sort}>{sort === "featured" && asked ? "Best match" : sortLabels[sort]}</option>)}
          </select>
        </label>
      </div>

      {choices.categories.length > 1 ? <div className="store-chips store-category-chips" role="group" aria-label="Categories">
        <button type="button" className="store-chip" aria-pressed={!filters.category} onClick={() => set({ category: "" })}>All</button>
        {mainCategories.map((category) => <button type="button" className="store-chip" key={category.slug} aria-pressed={chosenMain === category.slug} onClick={() => set({ category: filters.category === category.slug ? "" : category.slug })}>{category.name} <small>{category.count}</small></button>)}
      </div> : null}
      {subCategories.length > 0 ? <div className="store-chips store-category-chips" role="group" aria-label={`Inside ${mainCategories.find((category) => category.slug === chosenMain)?.name ?? "this category"}`} data-testid="store-subcategories">
        {subCategories.map((category) => <button type="button" className="store-chip" key={category.slug} aria-pressed={filters.category === category.slug} onClick={() => set({ category: filters.category === category.slug ? chosenMain : category.slug })}>{category.name} <small>{category.count}</small></button>)}
      </div> : null}

      {hasFilters ? <div className="store-chips store-filter-panel" id="store-filter-panel" data-open={open ? "true" : undefined} role="group" aria-label="Filters">
        {inStockChoice ? <button type="button" className="store-chip" aria-pressed={filters.inStock} onClick={() => set({ inStock: !filters.inStock })}>In stock</button> : null}
        {choices.onSale ? <button type="button" className="store-chip" aria-pressed={filters.onSale} onClick={() => set({ onSale: !filters.onSale })}>On sale</button> : null}
        {choices.ranges.map((range) => <button type="button" className="store-chip" key={range.key} aria-pressed={filters.price === range.key} onClick={() => set({ price: filters.price === range.key ? "" : range.key })}>{rangeLabel(range, wholeMoney)}</button>)}
      </div> : null}

      <div className="store-result-row">
        <p role="status">{looking ? "Looking..." : !active ? `${total.toLocaleString("en-US")} products` : results.exact.length === 0 && results.close.length > 0 ? `${results.close.length} close ${results.close.length === 1 ? "match" : "matches"}` : `${results.exact.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} products`}{active && understood && !results.relaxed ? ` (${understood})` : ""}</p>
        {active ? <button type="button" className="store-clear" onClick={() => onChange({ ...noFilters, sort: filters.sort })}><X size={14} /> Clear all</button> : null}
      </div>
    </section>
  );
}
