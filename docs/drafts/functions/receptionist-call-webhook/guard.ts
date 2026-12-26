// Keeps one phone conversation from going round in circles. The database already limits calls, minutes and hand-offs; this watches what happens INSIDE a call.
// Pure and provider-neutral: the vendor adapter feeds it every turn and does what it says. It holds only the last few phrases of a live call and stores nothing.
export type ConversationLimits = { silenceSeconds: number; sameWordsInARow: number; maxTurns: number; maxHandoffs: number };
export const CONVERSATION_LIMITS: ConversationLimits = Object.freeze({ silenceSeconds: 15, sameWordsInARow: 2, maxTurns: 30, maxHandoffs: 1 });

export type GuardStep = { action: "go_on" } | { action: "ask_differently" } | { action: "end"; reason: "silence" | "repeating" | "too_many_turns" | "machine"; say: string };
export type GuardState = { turns: number; handoffs: number; lastAssistant: string; assistantRepeats: number; lastCaller: string; callerRepeats: number };
export const newGuard = (): GuardState => ({ turns: 0, handoffs: 0, lastAssistant: "", assistantRepeats: 0, lastCaller: "", callerRepeats: 0 });

const GOODBYE = "Thank you for calling. The business will see that you called. Goodbye.";
const end = (reason: Extract<GuardStep, { action: "end" }>["reason"]): GuardStep => ({ action: "end", reason, say: GOODBYE });

// "Sorry, could you say that again?" and "sorry could you say that AGAIN" are the same words.
export function sameWords(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}
// Another machine on the line: phone menus, voicemail boxes and other assistants. Two machines being polite to each other is the most expensive loop there is.
const MACHINE = /\b(press (one|two|zero|[0-9]|pound|star)|after the (tone|beep)|leave (a|your) message|mailbox is full|your call is important to us|this is an ai assistant|i am an ai assistant|i am a virtual assistant|this is an automated)\b/;

// Call it after every finished turn. A short yes or no repeated by a caller is normal talk, so only phrases of three words or more count as repeating.
export function afterTurn(state: GuardState, speaker: "caller" | "assistant", said: string, limits: ConversationLimits = CONVERSATION_LIMITS): GuardStep {
  const words = sameWords(said);
  state.turns += 1;
  const long = words.split(" ").length >= 3;
  if (speaker === "caller") {
    if (MACHINE.test(words)) return end("machine");
    state.callerRepeats = long && words === state.lastCaller ? state.callerRepeats + 1 : 0;
    state.lastCaller = words;
    if (state.callerRepeats >= limits.sameWordsInARow) return end("repeating");
  } else {
    state.assistantRepeats = long && words === state.lastAssistant ? state.assistantRepeats + 1 : 0;
    state.lastAssistant = words;
    if (state.assistantRepeats >= limits.sameWordsInARow) return end("repeating");
  }
  if (state.turns >= limits.maxTurns) return end("too_many_turns");
  return state.assistantRepeats === 1 && speaker === "assistant" ? { action: "ask_differently" } : { action: "go_on" };
}
export const afterSilence = (seconds: number, limits: ConversationLimits = CONVERSATION_LIMITS): GuardStep => (seconds >= limits.silenceSeconds ? end("silence") : { action: "go_on" });
// One hand-off per call. A second try (the person did not pick up and the call came back) takes a message instead.
export function mayHandOff(state: GuardState, handoffNumber: string | null, limits: ConversationLimits = CONVERSATION_LIMITS): boolean {
  if (!handoffNumber || state.handoffs >= limits.maxHandoffs) return false;
  state.handoffs += 1;
  return true;
}
