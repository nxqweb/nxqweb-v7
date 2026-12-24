// What a client typed in the setup form, made fit for the build-plan task. The task has strict limits (generate-business-build-plan validateRequest), and an answer
// outside them used to fail the whole website build with an error nobody could act on: nine services, the same service twice, or "Warm" as the whole style answer.
// Nothing here adds a fact: words are only tidied, shortened or given their question back. Dependency-free (used by the planner, the setup form, the AI Desk and tests).
export const MAX_PLAN_SERVICES = 8;
const SERVICE_MAX = 120;

const oneLine = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/** Cut at a word, never in the middle of one (unless the text is a single endless word). */
export function clipWords(value, max) {
  const text = oneLine(value);
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return (space >= max * 0.6 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s\-,:;/]+$/, "");
}

/** The services as they go on the website: links and brackets out, one spelling of each, nothing too short or too long to be a name. Keeps the client's order. */
export function cleanServices(items) {
  const seen = new Set();
  const kept = [];
  for (const item of Array.isArray(items) ? items : []) {
    const name = clipWords(oneLine(item).replace(/(?:https?:\/\/|javascript:|data:|mailto:|tel:)\S*/gi, " ").replace(/[<>]/g, " "), SERVICE_MAX);
    const key = name.toLowerCase();
    if (name.length < 2 || seen.has(key)) continue;
    seen.add(key);
    kept.push(name);
  }
  return kept;
}

/** The input part of the build-plan task. A very short answer gets its question put in front, so the AI reads what the client meant and the length rule is met. */
export function planTaskInput(input) {
  const goals = clipWords(input.goals, 2500);
  const style = clipWords(input.desired_style, 1800);
  return {
    ...input,
    business_name: clipWords(input.business_name, 160),
    business_type: clipWords(input.business_type, 160),
    service_area: clipWords(input.service_area, 500),
    services: input.services.slice(0, MAX_PLAN_SERVICES),
    goals: goals.length < 10 ? `What makes the business different: ${goals}` : goals,
    desired_style: style.length < 5 ? `Style: ${style}` : style,
  };
}
