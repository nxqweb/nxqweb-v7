// Which Claude does which short step of the designer, and the most it can cost. Design work needs the strong one; a few short questions do not. The drawing itself has its own limit in dollars (LIMITS in design-parts.mjs).
// Prices in millionths of a dollar per token (Anthropic's price list, checked 2026-12-26).
export const MODELS = Object.freeze({
  small: { model: "claude-haiku-5-5", input: 0.1, output: 0.5 },
  strong: { model: "claude-opus-5-6", input: 4, output: 20 },
});
/** @type {Readonly<Record<string, { who: "small" | "strong"; maxTokens: number; effort: string }>>} */
export const STEPS = Object.freeze({
  questions: { who: "small", maxTokens: 1500, effort: "low" },
  ideas: { who: "strong", maxTokens: 9000, effort: "medium" },
  review: { who: "strong", maxTokens: 6000, effort: "medium" },
});
const PICTURE = 2500; // tokens; a picture of 1360 by 850 takes about 1,540 (width times height through 750), a phone one less
// The most a step can cost, held before it runs. Two characters a token is far below real text, so the input is never counted too small.
export const maxMicros = (step, system, user, pictures = 0) => { const s = STEPS[step]; const price = MODELS[s.who]; return Math.ceil(((system.length + user.length) / 2 + pictures * PICTURE) * price.input + s.maxTokens * price.output); };
export const realMicros = (step, usage) => { const price = MODELS[STEPS[step].who]; const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0); return Math.ceil((n(usage?.input_tokens) + n(usage?.cache_creation_input_tokens) * 1.25 + n(usage?.cache_read_input_tokens) * 0.1) * price.input + n(usage?.output_tokens) * price.output); };
