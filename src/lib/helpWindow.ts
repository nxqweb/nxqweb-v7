// Any page can open the Help window at the top of the portal, also straight on "Message a person". Nothing is sent by opening it.
export type HelpWish = { person?: boolean; text?: string };
const name = "portal-help-open";
export const openHelpWindow = (wish: HelpWish = {}): void => { window.dispatchEvent(new CustomEvent<HelpWish>(name, { detail: wish })); };
export function onHelpWish(act: (wish: HelpWish) => void): () => void {
  const hear = (event: Event) => act((event as CustomEvent<HelpWish>).detail ?? {});
  window.addEventListener(name, hear);
  return () => window.removeEventListener(name, hear);
}
