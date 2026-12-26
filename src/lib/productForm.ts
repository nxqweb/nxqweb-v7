// What the product form sends for sizes and scents, and what it says after saving. Pure, tested in scripts/test-product-form.mjs.

// A choice that was taken out while an order still needed it is only switched off (migration 351). The form does not show it again.
export function shownVariants<T extends { is_active?: boolean | null }>(variants: T[] | null | undefined): T[] {
  return (variants || []).filter((variant) => variant.is_active !== false);
}

// Sends the stock number the form was showing, so something sold while the form was open is not put back.
export function variantsToSave<T extends { id?: string }>(variants: T[], stockShown: Record<string, number>) {
  return variants.map((variant) => ({ ...variant, option_values: {}, ...(variant.id && variant.id in stockShown ? { inventory_quantity_shown: stockShown[variant.id] } : {}) }));
}

export function savedWords(wasVisible: boolean, statusNow: unknown): string {
  if (statusNow === "active") return "Saved. Customers see the change now.";
  if (wasVisible) return "Saved, but this product is hidden from your store now. Press Make visible on the Live store page to show it again.";
  return "Saved. Customers cannot see this product yet.";
}
