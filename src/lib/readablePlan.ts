// A website plan is stored as data. The owner reads it before saying yes, so it is shown as lines of text, not as code: our own bookkeeping (ids, fingerprints, versions) and empty parts are left out.
const bookkeeping = /(^|_)(id|ids|fingerprint|version|contract|validator|merge|generated_by|validated_at)$/;
const label = (key: string) => { const words = key.replaceAll("_", " ").trim(); return words.charAt(0).toUpperCase() + words.slice(1); };

function lines(value: unknown, depth: number): string[] {
  const pad = "  ".repeat(depth);
  if (value === null || value === undefined || value === "") return [];
  if (typeof value === "boolean") return [`${pad}${value ? "Yes" : "No"}`];
  if (typeof value !== "object") return String(value).split("\n").map((line) => pad + line);
  if (Array.isArray(value)) return value.flatMap((item) => { const inner = lines(item, 0); return inner.length ? inner.map((line, at) => `${pad}${at ? "  " : "- "}${line}`) : []; });
  return Object.entries(value).flatMap(([key, part]) => {
    if (bookkeeping.test(key)) return [];
    const inner = lines(part, depth + 1);
    if (!inner.length) return [];
    return inner.length === 1 && !Array.isArray(part) && typeof part !== "object" ? [`${pad}${label(key)}: ${inner[0].trim()}`] : [`${pad}${label(key)}:`, ...inner];
  });
}

export const readableText = (value: unknown): string => lines(value, 0).join("\n");

export function readablePlan(plan: Record<string, unknown>): { title: string; body: string }[] {
  return Object.entries(plan).flatMap(([key, value]) => { const body = bookkeeping.test(key) ? "" : readableText(value); return body ? [{ title: label(key), body }] : []; });
}
