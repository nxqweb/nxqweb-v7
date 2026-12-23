// The setup form writes words like "Not provided" where a client left something empty. Those words are for our own team and must never reach a public website.
// Dependency-free (used by the planner, the site builder and tests).
const PLACEHOLDER = /^(?:not provided\b.*|none|n\/a|single location|multiple locations|service areas \/ no storefront|national \/ online)\.?$/i;

/** The answer, or "" when the client did not really give one. */
export function realAnswer(value) {
  const text = typeof value === "string" ? value.trim() : "";
  return PLACEHOLDER.test(text) ? "" : text;
}

/** A longer text without the lines that only say an answer was left out ("Areas not served: Not provided"). */
export function realLines(value) {
  if (typeof value !== "string" || !/not provided/i.test(value)) return typeof value === "string" ? value.trim() : "";
  return value.split("\n").filter((line) => !/^(?:[^:\n]{1,60}:\s*)?not provided\b[^\n]*$/i.test(line.trim())).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
