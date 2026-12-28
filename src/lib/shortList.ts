// Long lists in the client's own pages (products, stock): show them in short steps and find one by typing, so a store with thousands of products stays quick to open and easy to use.
import { useMemo, useState } from "react";

const plain = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export function findInList<T>(items: T[], textOf: (item: T) => string, query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return words.length ? items.filter((item) => { const text = plain(textOf(item)); return words.every((word) => text.includes(word)); }) : items;
}

export const listStep = 50;
export type ShortList<T> = { shown: T[]; found: T[]; all: number; query: string; search: (query: string) => void; more: () => void };
// textOf must be a function that stays the same between renders (declare it outside the component).
export function useShortList<T>(items: T[], textOf: (item: T) => string): ShortList<T> {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(listStep);
  const found = useMemo(() => findInList(items, textOf, query), [items, textOf, query]);
  return { shown: found.slice(0, limit), found, all: items.length, query, search: (next) => { setQuery(next); setLimit(listStep); }, more: () => setLimit((now) => now + listStep) };
}

/** What a menu offers next to the find box: the first 200 that fit, and always the one that is picked. */
export function pickFrom<T>(list: Pick<ShortList<T>, "found">, picked: T | null | undefined): T[] {
  const first = list.found.slice(0, 200);
  return picked && !first.includes(picked) ? [picked, ...first] : first;
}
