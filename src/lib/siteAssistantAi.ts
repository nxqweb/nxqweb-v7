// "AI answers" on the My assistant page: the client's own switch, what the AI must not talk about, and this month's counts. The server's rules are in
// supabase/functions/answer-site-question/ai-core.ts; the money comes out of the client's one monthly AI allowance, never from a counter of its own.
import type { SupabaseClient } from "@supabase/supabase-js";

export const AI_RULES_LENGTH = 500;
export type AssistantAiCounts = { answered: number; notSure: number; wantsPerson: number; stopped: number };
export type AssistantAiState = { enabled: boolean; rules: string; counts: AssistantAiCounts };
export type AssistantAiGateway = { load(): Promise<AssistantAiState>; save(input: { enabled: boolean; rules: string }): Promise<AssistantAiState> };

export function readAiState(raw: unknown): AssistantAiState {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const month = (root.this_month && typeof root.this_month === "object" ? root.this_month : {}) as Record<string, unknown>;
  const count = (name: string) => { const value = Number(month[name]); return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0; };
  return {
    enabled: root.enabled === true,
    rules: typeof root.rules === "string" ? root.rules : "",
    counts: { answered: count("answered"), notSure: count("not_sure") + count("failed"), wantsPerson: count("wants_person"), stopped: count("trick") + count("spam") + count("off_topic") },
  };
}

export function aiCountLines(counts: AssistantAiCounts): string[] {
  const times = (value: number, one: string, many: string) => (value === 1 ? `1 ${one}` : `${value} ${many}`);
  return [
    times(counts.answered, "question answered by AI", "questions answered by AI"),
    times(counts.notSure, "question it was not sure about, so it showed your contact form", "questions it was not sure about, so it showed your contact form"),
    times(counts.wantsPerson, "visitor who wanted a person", "visitors who wanted a person"),
    times(counts.stopped, "spam, trick or off-topic question turned away", "spam, trick or off-topic questions turned away"),
  ];
}

export function friendlyAiError(message: unknown): string {
  const text = typeof message === "string" ? message : message instanceof Error ? message.message : "";
  return ["Choose on or off", "What the AI should not talk about", "Client workspace not found"].some((part) => text.includes(part))
    ? text.replace(/^.*?(ERROR:|error:)\s*/i, "").trim() : "That could not be saved right now. Nothing was changed. Please try again in a moment.";
}

export function createAssistantAiGateway(supabase: SupabaseClient): AssistantAiGateway {
  return {
    async load() {
      const result = await supabase.rpc("get_my_assistant_ai");
      if (result.error) throw new Error(result.error.message);
      return readAiState(result.data);
    },
    async save(input) {
      const result = await supabase.rpc("save_my_assistant_ai", { enabled_value: input.enabled, rules_value: input.rules });
      if (result.error) throw new Error(result.error.message);
      return readAiState(result.data);
    },
  };
}
