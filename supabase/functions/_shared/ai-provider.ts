// THE ONE SWITCH for the AI behind every feature. Which AI answers is decided here and nowhere else (how to switch: docs/AI_SWITCH.md).
//   NXQ_AI_MODEL_PROVIDER_TOKEN     the key. Alone it is enough: then Claude answers, with a fitting model for each job.
//   NXQ_AI_MODEL_PROVIDER_URL       only for an AI of our own: its full public https address, for example https://ai.example.com/v1/chat/completions
//   NXQ_AI_MODEL_PROVIDER_MODEL     needed for an AI of our own, optional for Claude.
//   NXQ_AI_MODEL_PROVIDER_PROTOCOL  rarely needed. Without it the address tells: ".../messages" speaks like Claude, anything else like most self-hosted AIs (Ollama, vLLM, LM Studio).
// Every feature writes its request once, the way Claude reads it. aiCall() and aiAnswer() translate for an AI of our own. No network and no environment here: the caller passes a lookup
// and does the one fetch itself, so its time limit, output limit and money hold stay where scripts/test-ai-loop-stops.mjs checks them.
import { ANTHROPIC_PROTOCOL, anthropicHeaders } from "./anthropic-messages.ts";
import { requirePublicHttpsUrl } from "./outbound-security.ts";

type JsonRecord = Record<string, unknown>;
const record = (value: unknown): JsonRecord => (value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {});

export const OPEN_CHAT_PROTOCOL = "openai_chat_completions" as const; // the common language of self-hosted AIs, whatever its name says
export type AiProtocol = typeof ANTHROPIC_PROTOCOL | typeof OPEN_CHAT_PROTOCOL;
export const CLAUDE_ADDRESS = "https://api.anthropic.com/v1/messages";
export const CLAUDE_DEFAULT_MODEL = "claude-sonnet-5-6"; // sorting change requests, build plans, sales drafts

export type AiProvider = { url: string; token: string; model: string; protocol: AiProtocol; claude: boolean };
export type Lookup = (name: string) => string | undefined;
export type AiSettings = { url: string; token: string; model: string; protocol: string };

export const aiSettings = (get: Lookup): AiSettings => {
  const read = (name: string) => get(name)?.trim() || "";
  return { url: read("NXQ_AI_MODEL_PROVIDER_URL"), token: read("NXQ_AI_MODEL_PROVIDER_TOKEN"), model: read("NXQ_AI_MODEL_PROVIDER_MODEL"), protocol: read("NXQ_AI_MODEL_PROVIDER_PROTOCOL") };
};

// ai: ready to use. problem: something is typed in but cannot work, in words for the owner. Both empty: no AI is set up.
export function resolveAi(settings: AiSettings, claudeModel = CLAUDE_DEFAULT_MODEL): { ai: AiProvider | null; problem: string } {
  const no = (problem = "") => ({ ai: null, problem });
  if (!settings.token) return no();
  let url: URL;
  try { url = requirePublicHttpsUrl(settings.url || CLAUDE_ADDRESS, "AI model provider URL"); } catch (error) { return no(error instanceof Error ? error.message : "AI model provider URL is invalid."); }
  const claude = url.hostname === new URL(CLAUDE_ADDRESS).hostname;
  const protocol = settings.protocol || (/\/messages\/?$/.test(url.pathname) ? ANTHROPIC_PROTOCOL : OPEN_CHAT_PROTOCOL);
  if (protocol !== ANTHROPIC_PROTOCOL && protocol !== OPEN_CHAT_PROTOCOL) return no(`NXQ_AI_MODEL_PROVIDER_PROTOCOL must be ${ANTHROPIC_PROTOCOL} or ${OPEN_CHAT_PROTOCOL}.`);
  if (claude && protocol !== ANTHROPIC_PROTOCOL) return no(`Claude needs the protocol ${ANTHROPIC_PROTOCOL}, or none at all.`);
  const model = settings.model || (claude ? claudeModel : "");
  if (!model) return no("An AI of our own needs NXQ_AI_MODEL_PROVIDER_MODEL.");
  if (model.length > 200) return no("AI model provider model is invalid.");
  return { ai: { url: url.toString(), token: settings.token, model, protocol, claude }, problem: "" };
}

// The settings the owner still has to look at, by name. Empty: the AI can be used.
export function missingAiSettings(get: Lookup): string[] {
  const settings = aiSettings(get);
  if (!settings.token) return ["NXQ_AI_MODEL_PROVIDER_TOKEN"];
  return resolveAi(settings).ai ? [] : ["NXQ_AI_MODEL_PROVIDER_URL", "NXQ_AI_MODEL_PROVIDER_MODEL", "NXQ_AI_MODEL_PROVIDER_PROTOCOL"];
}

// For a feature with its own model setting: with Claude only that setting or the feature's default counts, because its cost was worked out for it. An AI of our own uses the shared model name.
export function resolveFeatureAi(get: Lookup, modelSetting: string, claudeModel: string) {
  const settings = aiSettings(get);
  const own = get(modelSetting)?.trim() || "";
  const found = resolveAi({ ...settings, model: own || settings.model }, claudeModel);
  return found.ai?.claude && !own ? { ai: { ...found.ai, model: claudeModel }, problem: "" } : found;
}

// ---- one request, written the way Claude reads it

export type AiRequestBody = {
  model: string;
  max_tokens: number;
  system: string | Array<{ type: string; text: string }>;
  messages: Array<{ role: string; content: string | Array<{ type: string; text?: string }> }>;
  output_config?: { effort?: string; format?: { type: string; schema?: unknown } };
};

const words = (content: AiRequestBody["system"] | AiRequestBody["messages"][number]["content"]) =>
  typeof content === "string" ? content : content.map((part) => { if (part.type !== "text" || typeof part.text !== "string") throw new Error("Only text can be sent to an AI of our own."); return part.text; }).join("\n");

// Everything fetch() needs except the time limit, which the caller adds.
export function aiCall(ai: AiProvider, request: AiRequestBody): { method: "POST"; redirect: "error"; headers: Record<string, string>; body: string } {
  const base = { method: "POST", redirect: "error" } as const;
  if (ai.claude) return { ...base, headers: anthropicHeaders(ai.token), body: JSON.stringify(request) };
  const schema = request.output_config?.format?.schema;
  // Not every self-hosted AI keeps to a requested shape, so it is also said in words. The feature checks the answer either way.
  const system = `${words(request.system)}${schema ? `\n\nAnswer with one JSON object and nothing else. It has to fit this JSON schema:\n${JSON.stringify(schema)}` : ""}`;
  const bearer = { Authorization: `Bearer ${ai.token}` };
  if (ai.protocol === ANTHROPIC_PROTOCOL) return { ...base, headers: { ...anthropicHeaders(ai.token), ...bearer }, body: JSON.stringify({ ...request, model: ai.model, system }) };
  return {
    ...base,
    headers: { "Content-Type": "application/json", ...bearer },
    body: JSON.stringify({
      model: ai.model,
      max_tokens: request.max_tokens,
      messages: [{ role: "system", content: system }, ...request.messages.map((message) => ({ role: message.role, content: words(message.content) }))],
      ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "terium_answer", strict: true, schema } } } : {}),
    }),
  };
}

// Self-hosted AIs like to think out loud first or to wrap the JSON in a code block.
const bare = (text: string) => text.replace(/^\s*<think>[\s\S]*?<\/think>/, "").replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/, "$1").trim();

// The answer in Claude's shape, so anthropicOutput() and the cost count work for every AI.
export function aiAnswer(ai: AiProvider, body: unknown): JsonRecord {
  const root = record(body);
  if (ai.claude) return root;
  if (ai.protocol === ANTHROPIC_PROTOCOL) {
    const text = (Array.isArray(root.content) ? root.content : []).map(record).filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("");
    return { ...root, content: [{ type: "text", text: bare(text) }] };
  }
  const choice = record(Array.isArray(root.choices) ? root.choices[0] : null);
  const message = record(choice.message);
  const usage = record(root.usage);
  const refused = choice.finish_reason === "content_filter" || (typeof message.refusal === "string" && message.refusal.trim() !== "");
  return {
    stop_reason: refused ? "refusal" : choice.finish_reason === "stop" ? "end_turn" : choice.finish_reason === "length" ? "max_tokens" : choice.finish_reason ?? null,
    content: typeof message.content === "string" ? [{ type: "text", text: bare(message.content) }] : [],
    usage: typeof usage.completion_tokens === "number" ? { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens } : null,
  };
}
