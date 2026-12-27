// The adapter for one real phone company (Telnyx Voice API with its hosted AI assistant). Written 2026-12-25 from its public API description and tested with made-up events only:
// it has never talked to the real service. It is NOT in the provider list (provider.ts), so it cannot be selected. What only a real test call can prove is listed in README.md.
// How it works: every event is signed and answered at once; what to do with the call goes out as separate orders. Between events nothing is stored: the phone company hands our own
// small note (client_state) back with every event of the same call.
import { ASK_FOR, FIXED_MESSAGES, normalizePhone, type Instruction } from "./core.ts";
import { CONVERSATION_LIMITS, afterTurn, newGuard, type GuardStep } from "./guard.ts";
import { REPLAY_WINDOW_SECONDS, type CallEvent, type Command, type VoiceProvider } from "./provider.ts";

const API = "https://api.telnyx.com/v2";
const MAX_FORWARD_SECONDS = 3600; // a forwarded call is a talk between two people; an hour stops a line that was never hung up
const SPOKEN_VOICE = "AWS.Polly.Joanna-Neural"; // for the fixed messages only; the assistant has its own voice
const encoder = new TextEncoder();
type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? value as Raw : {});
const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.trim().length > 0 ? value.slice(0, max) : null);
function json(raw: string): Raw { try { return rec(JSON.parse(raw)); } catch { return {}; } }

// ---------- our note on the call ----------
// ai: the assistant talks. say: read a fixed message, then hang up. forward: put the caller through. bye: the conversation was stopped, a goodbye is being read. failed: the assistant did not start.
type Note = { p: "ai" | "say" | "forward" | "bye" | "failed"; say?: string; to?: string; handoff?: boolean; max?: number; from?: number };
const writeNote = (note: Note) => btoa(String.fromCharCode(...encoder.encode(JSON.stringify(note))));
function readNote(value: unknown): Note | null {
  if (typeof value !== "string" || value === "") return null;
  try {
    const note = json(new TextDecoder().decode(Uint8Array.from(atob(value), (c) => c.charCodeAt(0))));
    return ["ai", "say", "forward", "bye", "failed"].includes(String(note.p)) ? note as Note : null;
  } catch { return null; }
}

function read(raw: string) {
  const data = rec(json(raw).data);
  const p = rec(data.payload);
  const callId = typeof p.call_control_id === "string" && /^[A-Za-z0-9:_\-=+/.]{4,200}$/.test(p.call_control_id) ? p.call_control_id : null;
  return { type: typeof data.event_type === "string" ? data.event_type : "", at: Date.parse(String(data.occurred_at ?? "")), p, callId, note: readNote(p.client_state) };
}

// ---------- orders ----------
// The same order for the same call carries the same id, so an event that arrives twice never speaks or hangs up twice.
const order = (callId: string, name: string, step: string, body: Raw = {}, orElse?: Command): Command => ({ callId, name, body: { ...body, command_id: `terium-${name}-${step}` }, ...(orElse ? { orElse } : {}) });
const hangup = (callId: string, step: string) => order(callId, "hangup", step);
const speak = (callId: string, note: Note & { say: string }): Command => order(callId, "speak", note.p, { payload: note.say, voice: SPOKEN_VOICE, client_state: writeNote(note) }, hangup(callId, `${note.p}-fallback`));

// The phone company fills in {{names}} inside the words it is given, stored secrets included. Business facts are typed by clients, so the double brackets never go through.
const plain = (value: string) => value.replace(/[{}]{2,}/g, " ");

function instructionsFor(i: Extract<Instruction, { action: "answer" }>): string {
  return plain([
    "RULES (always follow, in this order):", ...i.rules.map((rule, n) => `${n + 1}. ${rule}`),
    i.moment,
    `Speak this language: ${i.language}. If the caller speaks another language you know, answer in theirs.`,
    `Words that mean an emergency: ${i.emergencyKeywords.join(", ")}.`,
    "Once the caller has confirmed the details, or as soon as they want to go, use take_message once. After that say goodbye and use hangup.",
    i.handoffNumber ? "To put a person on the line, first use take_message with what you know, then use transfer. Try this only once." : "",
    "", i.facts,
  ].filter((line, n, all) => line !== "" || all[n - 1] !== "").join("\n"));
}

const say = (description: string) => ({ type: "string", description });
export function takeMessageTool(url: string) {
  return {
    type: "webhook", timeout_ms: 5000,
    webhook: {
      name: "take_message", description: "Hands the caller's message to the business. Use it once per call, with only what the caller said.", url, method: "POST",
      body_parameters: {
        type: "object", required: ["reason"],
        properties: {
          name: say("The caller's name"), number: say("The number to call back, with country code"), reason: say("Why they called, in one or two sentences"),
          urgency: { type: "string", enum: ["low", "normal", "urgent", "emergency"] }, requested_start: say("The time they asked for, as an ISO 8601 date and time with offset. Leave out if none."),
          ...Object.fromEntries(Object.entries(ASK_FOR).map(([key, words]) => [key, say(`Only if you asked: ${words}`)])),
        },
      },
    },
  };
}

// Refusals where even a spoken message would be wrong: spam gets nothing, and the cost stop exists to stop spending. The caller hears a busy or declined line, which costs nothing.
const SILENT: Readonly<Record<string, "CALL_REJECTED" | "USER_BUSY">> = { spam_likely: "CALL_REJECTED", cost_blocked: "USER_BUSY", cost_estimate_missing: "USER_BUSY", switched_off: "USER_BUSY", number_unknown: "CALL_REJECTED" };

function lastStep(p: Raw): GuardStep {
  // The whole conversation comes with every event, so it is played through the guard again: no memory needed between events.
  const state = newGuard();
  let step: GuardStep = { action: "go_on" };
  for (const message of Array.isArray(p.message_history) ? p.message_history.map(rec) : []) {
    const said = text(message.content, 2000);
    if (!said || (message.role !== "user" && message.role !== "assistant")) continue;
    step = afterTurn(state, message.role === "user" ? "caller" : "assistant", said);
    if (step.action === "end") return step;
  }
  return step;
}

// ---------- reading a finished conversation ----------
type Heard = { readable: boolean; callerSpoke: boolean; passedOn: boolean; message: Raw | null };
function heard(p: Raw): Heard {
  const messages = Array.isArray(p.messages) ? p.messages.map(rec) : [];
  const calls = messages.flatMap((m) => (Array.isArray(m.tool_calls) ? m.tool_calls.map((c) => rec(rec(c).function)) : []));
  const spoken = messages.filter((m) => { const said = text(m.content, 200); return said !== null && !/^\W*redacted\W*$/i.test(said); });
  const taken = calls.filter((c) => c.name === "take_message").map((c) => json(String(c.arguments ?? ""))).filter((a) => Object.keys(a).length > 0);
  return { readable: spoken.length > 0 || calls.length > 0, callerSpoke: spoken.some((m) => m.role === "user"), passedOn: calls.some((c) => /transfer/i.test(String(c.name))), message: taken.at(-1) ?? null };
}

function endedEvent(p: Raw, callId: string): CallEvent {
  const h = heard(p); const m = h.message ?? {};
  const seconds = Number(p.duration_sec);
  const durationSeconds = Number.isFinite(seconds) ? Math.min(Math.max(Math.trunc(seconds), 0), 86_400) : 0;
  // A caller is never lost because words could not be read: the number they called from is enough to call back.
  const somebody = h.message !== null || h.passedOn || h.callerSpoke || (!h.readable && durationSeconds >= CONVERSATION_LIMITS.silenceSeconds);
  const requested = text(m.requested_start, 40);
  return {
    type: "call_ended", providerCallId: callId, durationSeconds, costCents: null, costLater: true,
    outcome: !somebody ? "no_answer" : h.passedOn ? "handed_off" : requested ? "booking_requested" : "lead_created",
    summary: !somebody ? null : text(m.reason, 500) ?? (h.readable ? "The caller hung up before leaving a full message." : "The words of this call could not be read. Please call back."),
    collected: {
      callerName: text(m.name, 300), callerNumber: normalizePhone(m.number) ?? (somebody ? normalizePhone(p.from) : null), reason: text(m.reason, 3000), urgency: text(m.urgency, 20), requestedStartIso: requested,
      extra: Object.fromEntries(Object.keys(ASK_FOR).flatMap((key) => { const kept = text(m[key], 500); return kept ? [[key, kept]] : []; })),
    },
  };
}

function costCents(p: Raw): number | null {
  const total = p.status === "success" && typeof p.total_cost === "string" && p.total_cost.trim() !== "" ? Number(p.total_cost) : NaN;
  const dollars = (Array.isArray(p.cost_parts) ? p.cost_parts : []).every((part) => String(rec(part).currency ?? "USD").toUpperCase() === "USD");
  return dollars && Number.isFinite(total) && total >= 0 ? Math.ceil(Number((total * 100).toFixed(6))) : null;
}

const decode = (value: string): Uint8Array<ArrayBuffer> | null => { try { return Uint8Array.from(atob(value.trim()), (c) => c.charCodeAt(0)); } catch { return null; } };

// assistantId: the one stored assistant (assistantSetup below). toolUrl: the address of this function. ask: made a parameter so tests never touch the network.
export function telnyxProvider(options: { assistantId: string; toolUrl: string; ask?: typeof fetch }): VoiceProvider {
  return {
    key: "telnyx",
    // The "secret" is the account's PUBLIC key: the phone company signs `timestamp|body` with Ed25519, and nobody else can.
    async verify(raw, headers, publicKey, nowSeconds) {
      const stamp = headers["telnyx-timestamp"] ?? ""; const key = decode(publicKey || ""); const signature = decode(headers["telnyx-signature-ed25519"] ?? "");
      if (!/^\d{1,12}$/.test(stamp) || key?.length !== 32 || signature?.length !== 64) return false;
      if (Math.abs(nowSeconds - Number(stamp)) > REPLAY_WINDOW_SECONDS) return false;
      try {
        const imported = await crypto.subtle.importKey("raw", key, { name: "Ed25519" }, false, ["verify"]);
        return await crypto.subtle.verify({ name: "Ed25519" }, imported, signature, encoder.encode(`${stamp}|${raw}`));
      } catch { return false; }
    },

    parse(raw) {
      const { type, p, callId, note } = read(raw);
      if (!callId) return null;
      if (type === "call.initiated") {
        // Calls WE place (putting a caller through) are announced with the same event; only a call that comes in starts the receptionist.
        const dialed = p.direction === "incoming" ? normalizePhone(p.to) : null;
        return dialed ? { type: "call_started", providerCallId: callId, dialedNumber: dialed, callerNumber: normalizePhone(p.from), spamLikely: /\b(spam|scam|fraud)(?![a-z])/i.test(`${p.call_screening_result ?? ""} ${p.caller_id_name ?? ""}`) } : null;
      }
      if (type === "call.conversation.ended") return endedEvent(p, callId);
      const nothing = { type: "call_ended" as const, providerCallId: callId, durationSeconds: 0, outcome: "error", summary: null, collected: { callerName: null, callerNumber: null, reason: null, urgency: null, requestedStartIso: null } };
      if (type === "call.conversation.start_failed") return { ...nothing, costCents: null, costLater: true };
      // No note means our answer never reached the call, so it never cost a conversation. With a note, the end of the conversation reports itself.
      if (type === "call.hangup" && !note) return { ...nothing, costCents: 0 };
      if (type === "call.cost") return { type: "call_cost", providerCallId: callId, costCents: costCents(p) };
      return null;
    },

    begin(instruction, raw) {
      const { callId, p, at } = read(raw);
      if (!callId || instruction.action === "already_started") return [];
      const answer = (note: Note, body: Raw = {}) => [order(callId, "answer", note.p, { ...body, client_state: writeNote(note) }, order(callId, "reject", "fallback", { cause: "USER_BUSY" }))];
      if (instruction.action === "forward") return answer({ p: "forward", to: instruction.number });
      if (instruction.action === "fixed_message") {
        const cause = Object.hasOwn(SILENT, instruction.reason) ? SILENT[instruction.reason] : null;
        return cause ? [order(callId, "reject", "refused", { cause })] : answer({ p: "say", say: instruction.message });
      }
      const tools: Raw[] = [{ type: "hangup", hangup: { description: "Ends the call, after you said goodbye." } }, takeMessageTool(options.toolUrl)];
      if (instruction.handoffNumber) tools.push({ type: "transfer", transfer: { from: normalizePhone(p.to) ?? instruction.handoffNumber, targets: [{ name: "The business", to: instruction.handoffNumber }] } });
      return answer(
        { p: "ai", handoff: instruction.handoffNumber !== null, max: instruction.maxSeconds, ...(Number.isFinite(at) ? { from: at } : {}) },
        { assistant: { id: options.assistantId, greeting: plain(instruction.opening), instructions: instructionsFor(instruction), tools } },
      );
    },

    during(raw) {
      const { type, at, p, callId, note } = read(raw);
      if (!callId || !note) return [];
      if (type === "call.answered") {
        if (note.p === "say") return [speak(callId, { p: "say", say: note.say || FIXED_MESSAGES.unavailable })];
        const to = note.p === "forward" ? normalizePhone(note.to) : null;
        if (to) return [order(callId, "transfer", "forward", { to, timeout_secs: 30, time_limit_secs: MAX_FORWARD_SECONDS, client_state: writeNote(note) }, speak(callId, { p: "say", say: FIXED_MESSAGES.unavailable }))];
        return note.p === "forward" ? [speak(callId, { p: "say", say: FIXED_MESSAGES.unavailable })] : [];
      }
      if (type === "call.speak.ended") return ["say", "bye", "failed"].includes(note.p) ? [hangup(callId, note.p)] : [];
      if (note.p !== "ai") return [];
      if (type === "call.conversation.start_failed") return [speak(callId, { p: "failed", say: FIXED_MESSAGES.unavailable })];
      if (type === "call.ai_gather.message_history_updated") {
        const step = lastStep(p);
        // The minutes this business has left, checked on every turn (the stored assistant has its own, longer stop).
        const over = Number.isFinite(at) && typeof note.from === "number" && typeof note.max === "number" && (at - note.from) / 1000 >= note.max;
        if (step.action !== "end" && !over) return [];
        // A machine gets no goodbye. A person hears one; the new note keeps the end of the conversation from hanging up in the middle of it.
        if (step.action === "end" && step.reason === "machine") return [hangup(callId, "machine")];
        const bye: Note & { say: string } = { p: "bye", say: step.action === "end" ? step.say : "We have reached the end of the time for this call. The business will see that you called. Goodbye." };
        return [order(callId, "ai_assistant_stop", "bye", { client_state: writeNote(bye) }), speak(callId, bye)];
      }
      if (type === "call.conversation.ended") {
        // The line stays open, and is paid for, until somebody hangs up. Only a caller who was put through to a person is left alone;
        // when the words cannot be read and a hand-off was possible, a live talk with a person may be going on, so it is not cut.
        const h = heard(p);
        return h.passedOn || (!h.readable && note.handoff === true) ? [] : [hangup(callId, "ended")];
      }
      return [];
    },

    // take_message only has to be answered: the words are read from the signed end of the conversation, so nothing is stored in the middle of a call.
    toolReply(raw) {
      const body = json(raw);
      return !("data" in body) && typeof body.reason === "string" ? { saved: true } : null;
    },

    async send(commands, apiKey) {
      const ask = options.ask ?? fetch;
      const once = async (command: Command) => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const answer = await ask(`${API}/calls/${encodeURIComponent(command.callId)}/actions/${command.name}`, {
              method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify(command.body), signal: AbortSignal.timeout(5000),
            });
            await answer.body?.cancel();
            if (answer.ok) return true;
            if (answer.status !== 429 && answer.status < 500) return false;
          } catch { /* tried once more */ }
        }
        return false;
      };
      let all = true;
      for (const command of commands) {
        let next: Command | undefined = command; let done = false;
        while (next && !done) { done = await once(next); next = next.orElse; }
        all = all && done;
      }
      return all;
    },
  };
}

// The body for creating the ONE stored assistant (by hand, once, with the owner's yes). Kept as code so a test can hold it to our rules: nothing recorded, nothing kept, short silences, Claude only.
export function assistantSetup(input: { model: string; modelKeyRef: string; voice: string }) {
  if (!/claude/i.test(input.model)) throw new Error("Only a Claude model may answer calls.");
  return {
    name: "Terium receptionist", model: input.model, llm_api_key_ref: input.modelKeyRef, greeting: FIXED_MESSAGES.unavailable,
    // Every call brings its own rules. If that ever fails, these are all the assistant has.
    instructions: "You are an AI assistant. Say that the business cannot take the call right now and ask the caller to try again later. Answer nothing else. Then use hangup.",
    tools: [{ type: "hangup", hangup: { description: "Ends the call." } }], enabled_features: ["telephony"], voice_settings: { voice: input.voice },
    telephony_settings: {
      time_limit_secs: 1800, user_idle_reply_secs: 8, user_idle_timeout_secs: CONVERSATION_LIMITS.silenceSeconds, send_message_history_updates: true, conversation_ended_full_history: true,
      recording_settings: { enabled: false }, supports_unauthenticated_web_calls: false,
    },
    privacy_settings: { data_retention: false },
  };
}
