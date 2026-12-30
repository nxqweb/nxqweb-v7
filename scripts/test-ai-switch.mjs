// The one AI switch (supabase/functions/_shared/ai-provider.ts): Claude with only a key, an AI of our own with an address, a key and a model name. Offline, no network, no secrets.
import { aiAnswer, aiCall, CLAUDE_ADDRESS, CLAUDE_DEFAULT_MODEL, missingAiSettings, resolveAi, aiSettings, resolveFeatureAi } from "../supabase/functions/_shared/ai-provider.ts";
import { anthropicOutput, anthropicPayload } from "../supabase/functions/_shared/anthropic-messages.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const env = (values) => (name) => ({ TOKEN: values.token, URL: values.url, MODEL: values.model, PROTOCOL: values.protocol })[name.replace("NXQ_AI_MODEL_PROVIDER_", "")] ?? values[name];
const resolve = (values) => resolveAi(aiSettings(env(values)));
const OWN = "https://ai.example.com/v1/chat/completions";

// Which AI
check("nothing set up: no AI and no complaint", same(resolve({}), { ai: null, problem: "" }) && same(resolve({ url: OWN, model: "x" }), { ai: null, problem: "" }));
const claude = resolve({ token: "k" }).ai;
check("only a key: Claude, its address and a current model", claude.claude && claude.url === CLAUDE_ADDRESS && claude.model === CLAUDE_DEFAULT_MODEL && claude.protocol === "anthropic_messages");
check("the four settings of before still mean the same", same(resolve({ token: "k", url: CLAUDE_ADDRESS, model: "claude-opus-5-6", protocol: "anthropic_messages" }).ai, { ...claude, model: "claude-opus-5-6" }));
const own = resolve({ token: "k", url: OWN, model: "our-model" }).ai;
check("an AI of our own needs only address, key and model", !own.claude && own.url === OWN && own.model === "our-model" && own.protocol === "openai_chat_completions");
check("the address tells how it speaks", resolve({ token: "k", url: "https://ai.example.com/v1/messages", model: "m" }).ai.protocol === "anthropic_messages");
check("our own AI is never asked for a Claude model", resolve({ token: "k", url: OWN }).ai === null && /MODEL/.test(resolve({ token: "k", url: OWN }).problem));
for (const [name, values] of Object.entries({
  "a home address": { url: "https://192.168.1.5/v1/chat/completions" }, "an address without https": { url: "http://ai.example.com/v1" }, "a computer's own name": { url: "https://localhost/v1" }, "a password in the address": { url: "https://a:b@ai.example.com/v1" },
  "an unknown protocol": { url: OWN, protocol: "openai_responses" }, "Claude with the wrong protocol": { protocol: "openai_chat_completions" }, "a lookalike of Claude's address without a model": { url: "https://api.anthropic.com.example.com/v1/messages", model: "" },
})) { const found = resolve({ token: "secret-key", model: "m", ...values }); check(`refused, with a reason that never shows the key: ${name}`, found.ai === null && found.problem !== "" && !found.problem.includes("secret-key")); }

// Features with a model setting of their own
const feature = (values) => resolveFeatureAi(env(values), "FEATURE_MODEL", "claude-haiku-5-5").ai;
check("with Claude a feature keeps the model its cost was worked out for", feature({ token: "k" }).model === "claude-haiku-5-5" && feature({ token: "k", model: "claude-opus-5-6" }).model === "claude-haiku-5-5" && feature({ token: "k", FEATURE_MODEL: "claude-sonnet-5-6" }).model === "claude-sonnet-5-6");
check("with our own AI it uses the shared model name, or its own setting", feature({ token: "k", url: OWN, model: "our-model" }).model === "our-model" && feature({ token: "k", url: OWN, model: "our-model", FEATURE_MODEL: "small" }).model === "small" && feature({ token: "k", url: OWN }) === null);
check("the setup page is told what is missing, by name", same(missingAiSettings(env({})), ["NXQ_AI_MODEL_PROVIDER_TOKEN"]) && missingAiSettings(env({ token: "k" })).length === 0 && missingAiSettings(env({ token: "k", url: OWN })).length === 3 && missingAiSettings(env({ token: "k", url: OWN, model: "m" })).length === 0);

// The request
const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"], additionalProperties: false };
const request = anthropicPayload({ model: claude.model, system: "SYS", user: "USER", schema, maxTokens: 900 });
const toClaude = aiCall(claude, request);
check("Claude gets the request exactly as written, with its own key header and no redirect", same(JSON.parse(toClaude.body), request) && toClaude.headers["x-api-key"] === "k" && !toClaude.headers.Authorization && toClaude.redirect === "error");
const toOwn = aiCall(own, request);
const sent = JSON.parse(toOwn.body);
check("our own AI gets the same words, limit and answer shape in its language", sent.model === "our-model" && sent.max_tokens === 900 && sent.messages[0].role === "system" && sent.messages[0].content.startsWith("SYS") && sent.messages[0].content.includes(JSON.stringify(schema)) && same(sent.messages[1], { role: "user", content: "USER" }) && same(sent.response_format.json_schema.schema, schema));
check("our own AI gets the key the usual way, never as Claude's header", toOwn.headers.Authorization === "Bearer k" && !toOwn.headers["x-api-key"] && toOwn.redirect === "error");
const parts = JSON.parse(aiCall(own, { ...request, system: [{ type: "text", text: "RULES", cache_control: { type: "ephemeral" } }] }).body);
check("rules written in parts arrive as plain words", parts.messages[0].content.startsWith("RULES") && !JSON.stringify(parts).includes("cache_control"));
let refused = false; try { aiCall(own, { ...request, messages: [{ role: "user", content: [{ type: "image" }] }] }); } catch { refused = true; }
check("a picture is refused instead of being dropped without a word", refused);

// The answer
const read = (ai, body) => { try { return anthropicOutput(aiAnswer(ai, body), "refused"); } catch (error) { return `! ${error.message}`; } };
const chat = (content, finish_reason = "stop", more = {}) => ({ choices: [{ finish_reason, message: { content, ...more } }], usage: { prompt_tokens: 7, completion_tokens: 3 } });
check("Claude's answer is read as before", read(claude, { stop_reason: "end_turn", content: [{ type: "text", text: "{}" }] }) === "{}");
check("our own AI's answer is read the same way", read(own, chat('{"a":"b"}')) === '{"a":"b"}' && same(aiAnswer(own, chat("{}")).usage, { input_tokens: 7, output_tokens: 3 }));
check("thinking out loud and code blocks around the answer are taken off", read(own, chat('<think>hm {"a":1}</think>\n```json\n{"a":"b"}\n```')) === '{"a":"b"}' && read({ ...own, protocol: "anthropic_messages" }, { stop_reason: "end_turn", content: [{ type: "thinking" }, { type: "text", text: '```\n{"a":"b"}\n```' }] }) === '{"a":"b"}');
check("a cut-off, refused, empty or strange answer is never used", ["! AI provider output was truncated", "! refused", "! refused", "! AI provider completed without", "! AI provider did not finish", "! AI provider did not finish"].every((start, i) => read(own, [chat("{", "length"), chat("x", "content_filter"), chat("", "stop", { refusal: "no" }), chat("  "), chat("{}", "tool_calls"), "nonsense"][i]).startsWith(start)));
check("no token count means the cost is unknown, so the whole hold stays", aiAnswer(own, { choices: [] }).usage === null);

console.log(failures ? `\n${failures} check(s) failed.` : "\nThe AI switch works (offline; no real AI was called).");
process.exit(failures ? 1 : 0);
