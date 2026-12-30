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

/** "Data: entry" is a word with a colon, not a link. */
const looseColon = (text) => text.replace(/\b(javascript|data|mailto|tel):(?=\s|$)/gi, "$1");

// The planner refuses any text that holds a link or bracket, and repeats the business name in its answers. So "Cupcakes <3" or "Big Data: Consulting" as a name
// would fail the whole build. Only the task gets this spelling; the website keeps the name exactly as the client wrote it.
const plainText = (value) => looseColon(oneLine(value)).replace(/<3/g, "\u2665").replace(/(?:https?:\/\/|javascript:|data:|mailto:|tel:)(?:www\.)?/gi, " ").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();

/** A one-letter name ("X") is real, but the task asks for two letters or more. */
const atLeastTwo = (value, extra) => (value.length === 1 ? `${value} ${extra}` : value);

/** The services as they go on the website: links and brackets out, one spelling of each, nothing too short or too long to be a name. Keeps the client's order. */
export function cleanServices(items) {
  const seen = new Set();
  const kept = [];
  let short = "";
  for (const item of Array.isArray(items) ? items : []) {
    const name = clipWords(looseColon(oneLine(item)).replace(/(?:https?:\/\/|javascript:|data:|mailto:|tel:)\S*/gi, " ").replace(/[<>]/g, " "), SERVICE_MAX);
    const key = name.toLowerCase();
    if (name.length === 1 && /[\p{L}\p{N}]/u.test(name)) short ||= name;
    if (name.length < 2 || seen.has(key)) continue;
    seen.add(key);
    kept.push(name);
  }
  // A stray letter is dropped, but when it is all the client wrote it is their service: without one the whole plan stops.
  return kept.length || !short ? kept : [atLeastTwo(short, "service")];
}

/** The input part of the build-plan task. A very short answer gets its question put in front, so the AI reads what the client meant and the length rule is met. */
export function planTaskInput(input) {
  const goals = clipWords(input.goals, 2500);
  const style = clipWords(input.desired_style, 1800);
  return {
    ...input,
    business_name: atLeastTwo(clipWords(plainText(input.business_name), 150), "business"),
    business_type: atLeastTwo(clipWords(plainText(input.business_type), 150), "business"),
    service_area: clipWords(input.service_area, 500),
    services: input.services.slice(0, MAX_PLAN_SERVICES),
    goals: goals.length < 10 ? `What makes the business different: ${goals}` : goals,
    desired_style: style.length < 5 ? `Style: ${style}` : style,
  };
}
