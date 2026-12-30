import { productsFromRows, unknownProducts, type MyProducts } from "./myProducts";
import { supabase } from "./supabaseClient";

// One read per page load. A database without list_my_products (migration 312 not applied yet) or any failure answers "unknown", which keeps today's cards.
let productsRead: Promise<MyProducts> | null = null;
export function readMyProducts(): Promise<MyProducts> {
  if (!supabase) return Promise.resolve(unknownProducts);
  productsRead ??= Promise.resolve(supabase.rpc("list_my_products")).then((res) => (res.error ? unknownProducts : productsFromRows(res.data)), () => unknownProducts);
  return productsRead;
}
