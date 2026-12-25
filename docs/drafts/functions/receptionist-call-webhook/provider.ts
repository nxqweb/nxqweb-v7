// The provider-neutral door for the AI receptionist. A real phone or voice-AI vendor gets its own small adapter that implements this interface; the Terium rules in
// core.ts never learn which vendor is behind it. The PRETEND provider below exists so the whole flow can be proven with no phone network, no account and no key.
// Pure: no network, no environment, no logging.
import type { Instruction } from "./core.ts";

export type CollectedDetails = {
  callerName: string | null;
  callerNumber: string | null;
  reason: string | null;
  urgency: string | null;
  requestedStartIso: string | null;
  // Answers to the extra questions the business picked (askFor in core.ts), by question key.
  extra?: Record<string, string>;
};

export type CallEvent =
  // spamLikely: the phone company itself marked the call as spam (true only when it says so).
  | { type: "call_started"; providerCallId: string; dialedNumber: string; callerNumber: string | null; spamLikely?: boolean }
  | {
    type: "call_ended"; providerCallId: string; durationSeconds: number; costCents: number | null;
    outcome: string; summary: string | null; collected: CollectedDetails;
    // True when the phone company sends the price in a later event: the reservation then stays held until that event settles it.
    costLater?: boolean;
  }
  | { type: "call_cost"; providerCallId: string; costCents: number | null };

// One order to the phone company about a live call. orElse is tried once when the order fails, so a caller is never left in silence.
export type Command = { callId: string; name: string; body: Record<string, unknown>; orElse?: Command };

export interface VoiceProvider {
  readonly key: string;
  // Must be checked BEFORE the body is parsed or trusted. Returns false for anything unsigned, tampered, too old or from the future.
  verify(raw: string, headers: Record<string, string>, secret: string, nowSeconds: number): Promise<boolean>;
  // Turns the vendor's body into an Terium event, or null for events we do not act on.
  parse(raw: string): CallEvent | null;
  // Only for phone companies that take orders in separate requests instead of in our answer. Both are pure: they decide, send() does.
  begin?(instruction: Instruction, raw: string): Command[];
  during?(raw: string): Command[];
  // The answer to a tool the assistant used during the call, or null when the request is not a tool.
  toolReply?(raw: string): Record<string, unknown> | null;
  send?(commands: readonly Command[], apiKey: string): Promise<boolean>;
}

export const REPLAY_WINDOW_SECONDS = 300;
const encoder = new TextEncoder();

export function constantTimeEqualText(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Signs a body the way the pretend provider does (used by tests to build valid and tampered requests).
export async function signPretendBody(secret: string, raw: string, timestampSeconds: number): Promise<string> {
  return `t=${timestampSeconds},v1=${await hmacHex(secret, `${timestampSeconds}.${raw}`)}`;
}

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.length > 0 ? value.slice(0, max) : null);

export const pretendProvider: VoiceProvider = {
  key: "pretend",
  async verify(raw, headers, secret, nowSeconds) {
    if (!secret) return false;
    const header = headers["x-pretend-signature"] || "";
    const parts = header.split(",").map((part) => part.trim().split("=", 2));
    const timestamp = Number(parts.find(([k]) => k === "t")?.[1]);
    const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v || "");
    if (!Number.isInteger(timestamp) || signatures.length === 0) return false;
    // Too old (replay) and from the future are both refused.
    if (Math.abs(nowSeconds - timestamp) > REPLAY_WINDOW_SECONDS) return false;
    const expected = await hmacHex(secret, `${timestamp}.${raw}`);
    return signatures.some((signature) => constantTimeEqualText(expected, signature));
  },
  parse(raw) {
    let body: Record<string, unknown>;
    try { const value = JSON.parse(raw); if (!value || typeof value !== "object" || Array.isArray(value)) return null; body = value as Record<string, unknown>; } catch { return null; }
    const providerCallId = text(body.call_id, 200);
    if (!providerCallId) return null;
    if (body.type === "call_started") {
      const dialed = text(body.dialed_number, 20);
      return dialed ? { type: "call_started", providerCallId, dialedNumber: dialed, callerNumber: text(body.caller_number, 40), spamLikely: body.spam_likely === true } : null;
    }
    if (body.type === "call_ended") {
      const c = (body.collected && typeof body.collected === "object" ? body.collected : {}) as Record<string, unknown>;
      const extraIn = (c.extra && typeof c.extra === "object" && !Array.isArray(c.extra) ? c.extra : {}) as Record<string, unknown>;
      const extra = Object.fromEntries(Object.entries(extraIn).slice(0, 10).flatMap(([key, value]) => { const kept = text(value, 500); return kept ? [[key, kept]] : []; }));
      const duration = Number(body.duration_seconds);
      const cost = body.cost_cents === null || body.cost_cents === undefined ? null : Number(body.cost_cents);
      return {
        type: "call_ended", providerCallId,
        durationSeconds: Number.isFinite(duration) ? Math.min(Math.max(Math.trunc(duration), 0), 86400) : 0,
        costCents: cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.trunc(cost) : null,
        outcome: text(body.outcome, 40) || "error",
        summary: text(body.summary, 2000),
        collected: { callerName: text(c.name, 300), callerNumber: text(c.number, 60), reason: text(c.reason, 3000), urgency: text(c.urgency, 20), requestedStartIso: text(c.requested_start, 40), extra },
      };
    }
    return null;
  },
};

// Only providers listed here can be selected. One real adapter is written next to this file (README.md) but NOT listed: adding it is one line, after the owner says yes to an account.
export const providers: Record<string, VoiceProvider> = { pretend: pretendProvider };
