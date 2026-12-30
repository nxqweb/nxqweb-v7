// The products of one store page. A small store has them all from the start. For a big one (storeShelf.ts) this fetches the rest the first time something needs it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabaseClient";
import { readShelf, readStoreProducts, shelfChoices, withFresh, type StoreShelf } from "./storeShelf";
import type { CartLine, StoreProduct } from "./storeCatalog";
import { filterChoices } from "./storeFilters";

const none: StoreProduct[] = [];

export function useStoreShelf(slug: string, first: StoreProduct[] | undefined, shelf: StoreShelf | null, openSlug: string) {
  const [all, setAll] = useState<StoreProduct[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [full, setFull] = useState<Record<string, StoreProduct>>({}); // opened products, with every photo and the whole description
  const asking = useRef(false);

  const load = useCallback(async () => {
    if (!shelf || !supabase || asking.current) return;
    asking.current = true;
    setFailed(false);
    const found = await readShelf(supabase, slug, shelf);
    if (found) setAll(found); // asked for once per visit
    else { asking.current = false; setFailed(true); }
  }, [shelf, slug]);

  const products = all ?? first ?? none;
  const listed = openSlug ? full[openSlug] ?? products.find((product) => product.slug === openSlug) ?? null : null;
  const wanted = shelf && openSlug && (!listed || listed.short) ? openSlug : "";
  useEffect(() => {
    if (!wanted || !supabase) return;
    let live = true;
    void readStoreProducts(supabase, slug, { slugs: [wanted] }).then((found) => { if (live && found?.[0]) setFull((now) => ({ ...now, [wanted]: found[0] })); });
    return () => { live = false; };
  }, [wanted, slug]);

  // The products behind a cart, fresh from the store. Small stores: null, the page asks for everything as before.
  const refresh = useCallback(async (cart: CartLine[]): Promise<StoreProduct[] | null> => {
    if (!shelf || !supabase) return null;
    const fresh = await readStoreProducts(supabase, slug, { variants: cart.map((line) => line.variant.id) });
    if (!fresh) return null;
    const asked = new Set(cart.map((line) => line.product.id));
    setAll((now) => (now ? withFresh(now, fresh, asked) : now));
    setFull({});
    return fresh;
  }, [shelf, slug]);

  const choices = useMemo(() => (shelf && !all ? shelfChoices(shelf) : filterChoices(products)), [shelf, all, products]);
  return { products, listed, choices, total: all ? all.length : shelf?.total ?? products.length, complete: !shelf || all !== null, failed, load, refresh };
}
