import { useState } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { formatMoney, type StoreProduct } from "../../lib/storeCatalog";
import { activeFilterCount, filterChoices, noFilters, rangeLabel, sortLabels, type StoreFilters, type StoreSort } from "../../lib/storeFilters";

// Search, category chips, filters and sorting above the product grid. Everything is a normal button, box or menu, so it works by keyboard and screen reader.
// On a phone the filters fold behind one "Filters" button. A choice that would change nothing in this store is not shown.
export function StoreFilterBar({ products, filters, shown, currency, viewOnly, showSearch, onChange }: {
  products: StoreProduct[]; filters: StoreFilters; shown: number; currency: string; viewOnly: boolean; showSearch: boolean; onChange: (next: StoreFilters) => void;
}) {
  const [open, setOpen] = useState(false);
  const choices = filterChoices(products);
  const set = (change: Partial<StoreFilters>) => onChange({ ...filters, ...change });
  const wholeMoney = (value: number) => formatMoney(value, currency).replace(/[.,]00(?=\D*$)/, "");
  const active = activeFilterCount(filters);
  const inStockChoice = choices.inStock && !viewOnly; // a menu has no stock
  const hasFilters = choices.ranges.length > 0 || choices.onSale || inStockChoice;
  const folded = Number(Boolean(filters.price)) + Number(filters.inStock) + Number(filters.onSale);

  return (
    <section className="store-filters" aria-label="Find products" data-testid="store-filters">
      <div className="store-filters-top">
        {showSearch ? <div className="store-filter-search" role="search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Search products" autoComplete="off" maxLength={80} placeholder="Search products" value={filters.query} onChange={(event) => set({ query: event.target.value })} />
        </div> : null}
        {hasFilters ? <button type="button" className="icon-btn store-filter-toggle" aria-expanded={open} aria-controls="store-filter-panel" onClick={() => setOpen((now) => !now)}><SlidersHorizontal size={16} /> Filters{folded ? ` (${folded})` : ""}</button> : null}
        <label className="store-sort"><span>Sort by</span>
          <select value={filters.sort} onChange={(event) => set({ sort: event.target.value as StoreSort })}>
            {choices.sorts.map((sort) => <option key={sort} value={sort}>{sortLabels[sort]}</option>)}
          </select>
        </label>
      </div>

      {choices.categories.length > 1 ? <div className="store-chips store-category-chips" role="group" aria-label="Categories">
        <button type="button" className="store-chip" aria-pressed={!filters.category} onClick={() => set({ category: "" })}>All</button>
        {choices.categories.map((category) => <button type="button" className="store-chip" key={category.slug} aria-pressed={filters.category === category.slug} onClick={() => set({ category: filters.category === category.slug ? "" : category.slug })}>{category.name} <small>{category.count}</small></button>)}
      </div> : null}

      {hasFilters ? <div className="store-chips store-filter-panel" id="store-filter-panel" data-open={open ? "true" : undefined} role="group" aria-label="Filters">
        {inStockChoice ? <button type="button" className="store-chip" aria-pressed={filters.inStock} onClick={() => set({ inStock: !filters.inStock })}>In stock</button> : null}
        {choices.onSale ? <button type="button" className="store-chip" aria-pressed={filters.onSale} onClick={() => set({ onSale: !filters.onSale })}>On sale</button> : null}
        {choices.ranges.map((range) => <button type="button" className="store-chip" key={range.key} aria-pressed={filters.price === range.key} onClick={() => set({ price: filters.price === range.key ? "" : range.key })}>{rangeLabel(range, wholeMoney)}</button>)}
      </div> : null}

      <div className="store-result-row">
        <p role="status">{active ? `${shown} of ${products.length} products` : `${products.length} products`}</p>
        {active ? <button type="button" className="store-clear" onClick={() => onChange({ ...noFilters, sort: filters.sort })}><X size={14} /> Clear all</button> : null}
      </div>
    </section>
  );
}
