// What a client saved, laid over the starting values of a form. The database answers "nothing yet" with null; a form field needs text, so an empty answer keeps the starting value.
// (A new store's setup page broke on exactly that, found 2026-12-27.)
export function savedOver<T extends object>(start: T, saved: unknown): T {
  const next = { ...start };
  if (!saved || typeof saved !== "object") return next;
  for (const [key, value] of Object.entries(saved)) if (value !== null && value !== undefined) (next as Record<string, unknown>)[key] = value;
  return next;
}
