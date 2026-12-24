import { lazy, type ReactNode } from "react";
import { ready } from "./firstPage";

type Component = (props: never) => ReactNode;

// React.lazy for a component with a name. One that is already here is handed over on the spot, so not even one frame of "Loading" is drawn.
export function named<M extends Record<K, Component>, K extends string>(loader: () => Promise<M>, key: K): M[K] {
  type Page = { default: () => ReactNode };
  return lazy((): Promise<Page> => {
    const here = ready.get(key) as Page["default"] | undefined;
    if (!here) return loader().then((page) => ({ default: page[key] as unknown as Page["default"] }));
    return { then: (done: (page: Page) => void) => done({ default: here }) } as unknown as Promise<Page>;
  }) as unknown as M[K];
}
