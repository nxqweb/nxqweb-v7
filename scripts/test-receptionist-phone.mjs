// Offline test: the adapter for a real phone company (draft at docs/drafts/functions/receptionist-call-webhook/telnyx.ts), 2026-12-25. Made-up events in the shapes of the public API description.
// No phone network, no account, no key, no real call. Proves our side only: what the real service does is for the first test calls (README.md, "First test calls").
import fs from "node:fs";
import { FIXED_MESSAGES, handleCallCost, handleCallEnded, handleCallStarted } from "../docs/drafts/functions/receptionist-call-webhook/core.ts";
import { pickProvider } from "../docs/drafts/functions/receptionist-call-webhook/pick.ts";
import { pickModel, preparePhone, savedSetup } from "../docs/drafts/functions/receptionist-call-webhook/prepare.ts";
import { assistantSetup, telnyxProvider } from "../docs/drafts/functions/receptionist-call-webhook/telnyx.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const dir = "docs/drafts/functions/receptionist-call-webhook";
const CALL = "v3:MdI91X4lWFEs7IgbBEOT9M4AigoY08M0WWZFISt1Yw2axZ_IiE4pqg";
const sent = []; let answers = [];
const ask = async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); const next = answers.shift() ?? 200; if (next === "down") throw new Error("no network"); return new Response("{}", { status: next }); };
const phone = telnyxProvider({ assistantId: "assistant-1", toolUrl: "https://example.com/tool", ask });
const T0 = Date.parse("2026-12-25T10:00:00Z");
const event = (type, payload = {}, seconds = 0) => JSON.stringify({ data: { record_type: "event", event_type: type, id: "e-1", occurred_at: new Date(T0 + seconds * 1000).toISOString(), payload: { call_control_id: CALL, call_leg_id: "leg-1", call_session_id: "s-1", ...payload } }, meta: { attempt: 1 } });
const ringing = (extra = {}) => event("call.initiated", { direction: "incoming", state: "parked", from: "+15557770001", to: "+15550001111", ...extra });
const noteOf = (command) => command.body.client_state;
const names = (commands) => commands.map((c) => c.name).join(" ");

// ======== signatures: real Ed25519 keys made for this run ========
const b64 = (bytes) => Buffer.from(bytes).toString("base64");
const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const publicKey = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
const now = 1_800_000_000;
const signed = async (raw, at = now, key = pair.privateKey) => ({ "telnyx-timestamp": String(at), "telnyx-signature-ed25519": b64(await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(`${at}|${raw}`))) });
const good = await signed(ringing());
check("an event signed by the phone company is accepted", await phone.verify(ringing(), good, publicKey, now) === true);
const other = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
check("a changed body, a changed time, someone else's key, no key, no headers and junk are all refused", (await Promise.all([
  phone.verify(`${ringing()} `, good, publicKey, now), phone.verify(ringing(), { ...good, "telnyx-timestamp": String(now + 1) }, publicKey, now), phone.verify(ringing(), await signed(ringing(), now, other.privateKey), publicKey, now),
  phone.verify(ringing(), good, "", now), phone.verify(ringing(), {}, publicKey, now), phone.verify(ringing(), { ...good, "telnyx-signature-ed25519": "%%%" }, publicKey, now), phone.verify(ringing(), { ...good, "telnyx-timestamp": "soon" }, publicKey, now),
])).every((ok) => ok === false));
check("an event older than five minutes is refused, also when the signature is right", await phone.verify(ringing(), await signed(ringing(), now - 301), publicKey, now) === false && await phone.verify(ringing(), await signed(ringing(), now - 299), publicKey, now) === true);

// ======== a call comes in ========
const started = phone.parse(ringing());
check("a call that comes in starts the receptionist", started.type === "call_started" && started.providerCallId === CALL && started.dialedNumber === "+15550001111" && started.callerNumber === "+15557770001" && started.spamLikely === false);
check("a call we place ourselves never starts it (that would be a loop)", phone.parse(ringing({ direction: "outgoing" })) === null && phone.parse(event("call.initiated", { from: "+15557770001", to: "+15550001111" })) === null);
check("a hidden or web caller has no number, and is not invented", phone.parse(ringing({ from: "anonymous" })).callerNumber === null && phone.parse(ringing({ from: "sip:x@example.com" })).callerNumber === null);
check("a spam mark from the phone company is passed on", phone.parse(ringing({ caller_id_name: "SPAM LIKELY" })).spamLikely === true && phone.parse(ringing({ call_screening_result: "scam_likely" })).spamLikely === true && phone.parse(ringing({ caller_id_name: "Spamela Jones" })).spamLikely === false);
check("junk, an unknown event and a call id with a path in it do nothing", [phone.parse("not json"), phone.parse("[]"), phone.parse(event("call.bridged")), phone.parse(ringing({ call_control_id: "../x?y" }))].every((v) => v === null) && phone.during("not json").length === 0);

const deps = { startCall: async () => ({ ok: true, allowed: true, reason: "allowed", call_id: "call-uuid-1", client_id: "c1", greeting_name: "Bright Pipe", handoff_number: "+15559990000", urgent_keywords: ["sparks"], language: "en", max_seconds: 120, ask_for: ["address"] }), blockCall: async () => {}, reserveCost: async () => ({ allowed: true }), loadFacts: async () => ["Hours: 9 to 5.", "Name: {{#integration_secret}}key{{/integration_secret}}"] };
const config = { enabled: true, providerKey: "telnyx", estimatedCentsPerMinute: 10 };
const instruction = await handleCallStarted(started, deps, config);
const [answer] = phone.begin(instruction, ringing());
const assistant = answer.body.assistant;
check("the call is answered with our own opening, rules and facts for this call", answer.name === "answer" && assistant.id === "assistant-1" && assistant.greeting.startsWith("Hello, this is an AI assistant answering for Bright Pipe") && instruction.rules.every((rule) => assistant.instructions.includes(rule)) && assistant.instructions.includes("Hours: 9 to 5."));
check("the facts come last, after every rule", assistant.instructions.indexOf("BUSINESS FACTS (") > assistant.instructions.indexOf(instruction.rules.at(-1)) && assistant.instructions.trimEnd().endsWith("END OF BUSINESS FACTS"));
check("double brackets from a client never reach the phone company (it would fill in stored secrets)", !/\{\{|\}\}/.test(assistant.instructions + assistant.greeting));
check("the assistant can only take a message, pass on to the business's own number, and hang up", assistant.tools.map((t) => t.type).join() === "hangup,webhook,transfer" && assistant.tools[2].transfer.targets.length === 1 && assistant.tools[2].transfer.targets[0].to === "+15559990000");
check("no recording is ever asked for", !/record/.test(JSON.stringify(answer.body).replace(/may be recorded or transcribed/g, "")));
const looped = await handleCallStarted(started, { ...deps, startCall: async () => ({ ...(await deps.startCall()), loop_stopped: true }) }, config);
check("a call that came round again cannot be passed on", !JSON.stringify(phone.begin(looped, ringing())[0].body.assistant.tools).includes("transfer"));
check("an event that arrives twice gives no second answer", phone.begin({ action: "already_started", callId: "x" }, ringing()).length === 0 && phone.begin(instruction, ringing())[0].body.command_id === answer.body.command_id);

// ======== calls the assistant does not take ========
const message = (reason) => ({ action: "fixed_message", reason, message: FIXED_MESSAGES.unavailable });
check("spam and a reached cost stop are turned away without picking up, so they cost nothing", ["spam_likely", "cost_blocked", "cost_estimate_missing", "switched_off", "number_unknown"].every((reason) => names(phone.begin(message(reason), ringing())) === "reject"));
const [pickUp] = phone.begin(message("busy"), ringing());
const [spoken] = phone.during(event("call.answered", { client_state: noteOf(pickUp) }));
check("other refusals are spoken once and then hung up", pickUp.name === "answer" && !pickUp.body.assistant && spoken.name === "speak" && spoken.body.payload === FIXED_MESSAGES.unavailable && names(phone.during(event("call.speak.ended", { client_state: noteOf(spoken) }))) === "hangup");
const [toForward] = phone.begin({ action: "forward", reason: "busy", number: "+15559990000" }, ringing());
const [through] = phone.during(event("call.answered", { client_state: noteOf(toForward) }));
check("forwarding goes to the business's number, with an end time, and speaks if that fails", through.name === "transfer" && through.body.to === "+15559990000" && through.body.time_limit_secs <= 3600 && through.orElse.name === "speak" && through.orElse.orElse.name === "hangup");

// ======== during the conversation ========
const ai = noteOf(answer);
const turn = (history, seconds = 30, state = ai) => phone.during(event("call.ai_gather.message_history_updated", { client_state: state, message_history: history }, seconds));
const said = (role, content) => ({ role, content });
check("a normal conversation is left alone", turn([said("assistant", "How can I help you today?"), said("user", "My sink is leaking"), said("assistant", "What is your name?"), said("user", "Maya")]).length === 0 && turn([]).length === 0);
const same = Array.from({ length: 3 }, () => said("user", "I would like to order a pizza"));
const stop = turn(same);
check("the same words three times: stopped, a goodbye, then the line is closed", names(stop) === "ai_assistant_stop speak" && names(phone.during(event("call.speak.ended", { client_state: noteOf(stop[1]) }))) === "hangup" && stop[1].orElse.name === "hangup");
check("the end of a stopped conversation does not cut off the goodbye", phone.during(event("call.conversation.ended", { client_state: noteOf(stop[0]), messages: [] })).length === 0);
check("another machine is hung up on at once", names(turn([said("user", "Please leave your message after the tone")])) === "hangup");
check("thirty turns is the end", turn(Array.from({ length: 29 }, (_, i) => said(i % 2 ? "assistant" : "user", `sentence number ${i}`))).length === 0 && names(turn(Array.from({ length: 30 }, (_, i) => said(i % 2 ? "assistant" : "user", `sentence number ${i}`)))) === "ai_assistant_stop speak");
check("the minutes a business has left end the call, on time", turn([said("user", "And another thing")], 119).length === 0 && names(turn([said("user", "And another thing")], 120)) === "ai_assistant_stop speak");
check("a note that is not ours does nothing", ["", "%%%", Buffer.from('{"p":"other"}').toString("base64"), undefined].every((state) => turn(same, 30, state ?? null).length === 0));
check("the assistant's own tool gets a short answer, an event never does", phone.toolReply(JSON.stringify({ reason: "Leak" })).saved === true && phone.toolReply(ringing()) === null && phone.toolReply("x") === null);

// ======== the end of a conversation ========
const tool = (name, args) => ({ role: "assistant", tool_calls: [{ id: "t", type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }] });
const over = (messages, extra = {}) => event("call.conversation.ended", { client_state: ai, duration_sec: 71, from: "+15557770001", to: "+15550001111", messages, ...extra });
const full = over([said("assistant", "How can I help?"), said("user", "My ceiling leaks"), tool("take_message", { name: "Maya Torres", number: "+15551234567", reason: "Water through the ceiling", urgency: "urgent", address: "1 Main St", card: "4111" }), said("assistant", "Goodbye")]);
const done = phone.parse(full);
check("the message is read from the signed end of the call", done.outcome === "lead_created" && done.durationSeconds === 71 && done.collected.callerName === "Maya Torres" && done.collected.callerNumber === "+15551234567" && done.collected.reason === "Water through the ceiling" && done.collected.extra.address === "1 Main St" && !JSON.stringify(done).includes("4111"));
check("the open line is hung up after the conversation, so nobody pays for silence", names(phone.during(full)) === "hangup");
const passed = over([said("user", "A person please"), tool("take_message", { reason: "Wants a person" }), tool("transfer_to_the_business", {})]);
check("a caller who was put through to a person is never cut off", phone.parse(passed).outcome === "handed_off" && phone.during(passed).length === 0);
check("a wish for a time becomes a booking request", phone.parse(over([tool("take_message", { reason: "Water heater", requested_start: "2027-01-07T14:00:00-08:00" })])).outcome === "booking_requested");
const early = phone.parse(over([said("assistant", "How can I help?"), said("user", "Hi, um")]));
check("a caller who hangs up halfway is still in the list, with the number they called from", early.outcome === "lead_created" && early.collected.callerNumber === "+15557770001" && /hung up/.test(early.summary));
check("a caller who never spoke is not made into a customer", phone.parse(over([said("assistant", "How can I help?")])).outcome === "no_answer" && phone.parse(over([said("assistant", "How can I help?")])).collected.callerNumber === null);
const hidden = [over([], {}), over(undefined), over([said("user", "[REDACTED]"), said("assistant", "[REDACTED]")])];
check("when the words are held back, the number still reaches the business and a live talk is not cut", hidden.every((raw) => phone.parse(raw).outcome === "lead_created" && phone.parse(raw).collected.callerNumber === "+15557770001" && /could not be read/.test(phone.parse(raw).summary) && phone.during(raw).length === 0));
check("broken tool words and a silly length do no harm", phone.parse(over([tool("take_message", "{broken"), said("user", "hello there")], { duration_sec: -5 })).durationSeconds === 0);
const failed = event("call.conversation.start_failed", { client_state: ai, reason: "service_error" });
check("if the assistant cannot start, the caller hears a message and the call is closed in our list", names(phone.during(failed)) === "speak" && phone.parse(failed).outcome === "error" && phone.parse(failed).durationSeconds === 0);
check("a hang-up settles only a call that never got our answer; otherwise the conversation reports itself", phone.parse(event("call.hangup")).costCents === 0 && phone.parse(event("call.hangup", { client_state: ai })) === null);

// ======== money: the price comes after the call ========
const price = (payload) => phone.parse(event("call.cost", { status: "success", total_cost: "0.0712", cost_parts: [{ currency: "USD", cost: "0.0712" }], ...payload }));
check("the price is read in whole cents, rounded up", price({}).type === "call_cost" && price({}).costCents === 8 && price({ total_cost: "0.07" }).costCents === 7 && price({ total_cost: "0" }).costCents === 0);
check("a price that is missing, failed or in other money is unknown, never zero", [{ total_cost: null }, { status: "error" }, { total_cost: "abc" }, { total_cost: "-1" }, { cost_parts: [{ currency: "EUR" }] }].every((p) => price(p).costCents === null));
const world = (status) => { const log = []; return { log, findCall: async () => (status ? { id: "call-uuid-1", status, urgentKeywords: [] } : null), finishCall: async () => ({ ok: true, billed_minutes: 2 }), reservedCents: async () => 20, finalizeCost: async (key, cents) => { log.push(cents); } }; };
const w1 = world("active"); const ended = await handleCallEnded(done, w1, { providerKey: "telnyx" });
check("at the end of the call the reservation stays held, with no false alarm", ended.ok && ended.status === "settled" && ended.alerts.length === 0 && w1.log.length === 0);
const w2 = world("finished"); const settled = await handleCallCost(price({}), w2, { providerKey: "telnyx" });
check("the later price settles it", settled.ok && w2.log.join() === "8" && settled.alerts.length === 0);
const w3 = world("finished"); const tooMuch = await handleCallCost(price({ total_cost: "0.50" }), w3, { providerKey: "telnyx" });
check("a price above the reservation raises an alert and settles at the reservation", w3.log.join() === "20" && tooMuch.alerts[0]?.type === "cost_overrun");
const w4 = world("active"); const tooSoon = await handleCallCost(price({}), w4, { providerKey: "telnyx" });
check("a price that overtakes the end of the call is asked for again", tooSoon.ok === false && tooSoon.retry === true && w4.log.length === 0);
check("a price for a call we do not know, or refused, settles nothing", (await handleCallCost(price({}), world(null), { providerKey: "telnyx" })).status === "ignored" && (await handleCallCost(price({}), world("blocked"), { providerKey: "telnyx" })).status === "ignored");

// ======== sending the orders ========
answers = [200];
check("an order goes to the right call with the key in the header only", await phone.send([answer], "KEY_FAKE") === true && sent[0].url === `https://api.telnyx.com/v2/calls/${encodeURIComponent(CALL)}/actions/answer` && sent[0].init.headers.Authorization === "Bearer KEY_FAKE" && !sent[0].init.body.includes("KEY_FAKE"));
sent.length = 0; answers = ["down", 503, 200];
check("no network twice: the caller gets a busy line instead of ringing forever", await phone.send([answer], "k") === true && sent.map((s) => s.url.split("/").at(-1)).join() === "answer,answer,reject");
sent.length = 0; answers = [422, 422, 422];
check("a refused order is not repeated, and a dead call ends quietly", await phone.send([through], "k") === false && sent.length === 3);

// ======== the stored assistant and the off position ========
const setup = assistantSetup({ model: "anthropic/claude-example", modelKeyRef: "ref", voice: "v" });
check("the stored assistant records nothing, keeps nothing and stops on silence", setup.telephony_settings.recording_settings.enabled === false && setup.privacy_settings.data_retention === false && setup.telephony_settings.user_idle_timeout_secs === 15 && setup.telephony_settings.send_message_history_updates === true && setup.telephony_settings.conversation_ended_full_history === true && setup.telephony_settings.supports_unauthenticated_web_calls === false);
let refused = false; try { assistantSetup({ model: "openai/gpt-x", modelKeyRef: "r", voice: "v" }); } catch { refused = true; }
check("only a Claude model may answer calls", refused);
check("it is chosen by its name in the settings, an unknown name chooses nobody, and the function is not adopted", pickProvider("telnyx", { assistantId: "", toolUrl: "https://t.test" })?.key === "telnyx" && ["", "toString", "Telnyx "].every((name) => pickProvider(name, { assistantId: "", toolUrl: "" }) === null) && !fs.existsSync("supabase/functions/receptionist-call-webhook"));

// ======== the owner's "Set up the phone side" button ========
// A made-up phone company that remembers what was created.
function company(options = {}) {
  const log = []; const secrets = options.secrets ?? []; const made = { assistants: 0, apps: 0 };
  const answer = (status, body) => new Response(JSON.stringify(body), { status });
  const ask = async (url, init) => {
    const path = url.replace("https://api.telnyx.com/v2", ""); const body = init.body ? JSON.parse(init.body) : null; log.push({ path, method: init.method, body, auth: init.headers.Authorization });
    if (options.down) throw new Error("no network");
    if (options.badKey) return answer(401, {});
    if (path === "/ai/openai/models") return answer(200, { data: (options.models ?? ["anthropic/claude-haiku-4-5", "anthropic/claude-haiku-5-5", "anthropic/claude-haiku-4-5-20251001", "anthropic/claude-opus-5-6", "openai/gpt-x"]).map((id) => ({ id })) });
    if (path.startsWith("/integration_secrets") && init.method === "GET") return answer(200, { data: secrets.map((identifier) => ({ identifier })) });
    if (path === "/integration_secrets") { if (options.secretRefused) return answer(422, {}); secrets.push(body.identifier); return answer(201, { data: {} }); }
    if (path === "/ai/assistants") { made.assistants += 1; return answer(200, { id: `assistant-${made.assistants}` }); }
    if (path === "/call_control_applications") { made.apps += 1; return answer(201, { data: { id: `90${made.apps}` } }); }
    return answer(options.deleted ? 404 : 200, {});
  };
  return { ask, log, secrets, made };
}
const press = (fake, extra = {}) => preparePhone({ phoneKey: "KEY_FAKE", aiKey: "AI_FAKE", callsUrl: "https://t.test/calls", saved: null, now: "2026-12-27T00:00:00Z", ask: fake.ask, ...extra });
const c1 = company(); const first = await press(c1);
check("one press hands over the key and creates the assistant and the phone app", first.ok && first.setup.assistantId === "assistant-1" && first.setup.appId === "901" && c1.secrets.length === 1 && c1.log.every((l) => l.auth === "Bearer KEY_FAKE"));
const sentAssistant = c1.log.find((l) => l.path === "/ai/assistants").body; const sentApp = c1.log.find((l) => l.path === "/call_control_applications").body;
check("the assistant gets our rules and the newest quick Claude, the app gets our address and reports the price of a call", sentAssistant.model === "anthropic/claude-haiku-5-5" && sentAssistant.llm_api_key_ref === c1.secrets[0] && sentAssistant.privacy_settings.data_retention === false && sentApp.webhook_event_url === "https://t.test/calls" && sentApp.call_cost_in_webhooks === true && sentApp.webhook_api_version === "2");
check("the AI key goes to one place only and is in nothing we keep", c1.log.filter((l) => JSON.stringify(l.body ?? "").includes("AI_FAKE")).map((l) => l.path).join() === "/integration_secrets" && !JSON.stringify(first).includes("FAKE") && !c1.secrets[0].includes("AI_FAKE"));
check("it buys no number and places no call", c1.log.every((l) => !/number_orders|phone_numbers|\/calls/.test(l.path)));
c1.log.length = 0; const again = await press(c1, { saved: savedSetup(first.setup) });
check("pressing again renews and creates nothing twice", again.ok && again.setup.assistantId === "assistant-1" && c1.made.assistants === 1 && c1.made.apps === 1 && c1.secrets.length === 1);
const newKey = await press(c1, { saved: savedSetup(first.setup), aiKey: "AI_OTHER" });
check("a new AI key gets its own name and the assistant moves to it", newKey.ok && c1.secrets.length === 2 && c1.log.findLast((l) => l.path === "/ai/assistants/assistant-1").body.llm_api_key_ref === c1.secrets[1]);
const gone = company({ deleted: true }); const rebuilt = await press(gone, { saved: savedSetup(first.setup) });
check("what was deleted at the phone company is created again", rebuilt.ok && gone.made.assistants === 1 && gone.made.apps === 1);
check("each problem has its own answer", (await press(company({ badKey: true }))).reason === "phone_key" && (await press(company({ models: ["openai/gpt-x"] }))).reason === "no_claude" && (await press(company({ secretRefused: true }))).reason === "ai_key" && (await press(company({ down: true }))).reason === "company");
check("a saved setup that makes no sense counts as none, and a model list that makes no sense picks none", savedSetup({ assistantId: "../x", appId: "9" }) === null && savedSetup(null) === null && pickModel({ data: "x" }) === null);
const index = fs.readFileSync(`${dir}/index.ts`, "utf8");
check("only the owner's own login can press it", index.indexOf('asCaller.rpc("is_nxq_owner")') > 0 && index.indexOf("owner.data !== true") < index.indexOf("await preparePhone("));
check("the handler checks the signature before the tool answer, the orders and the event", index.indexOf("provider.verify(") > 0 && ["provider.toolReply", "provider.during", "provider.parse(", "provider.begin("].every((part) => index.indexOf(part) > index.indexOf("provider.verify(")));
check("the adapter writes nothing to the log", !/console\./.test(fs.readFileSync(`${dir}/telnyx.ts`, "utf8")));

if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll phone adapter checks passed (offline, made-up events; no real call was placed).");
