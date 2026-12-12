// Gateway for the "My calls" page: calls the client functions of migration 306 (supabase/migrations/306_ai_receptionist.sql). Only used once the ONE switch in
// src/lib/receptionistConfig.ts is set. Reads go through the row rules (a client sees only its own rows); writes go through client_update_my_receptionist.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ReceptionistCall, ReceptionistGateway, ReceptionistSettings, ReceptionistState } from "./receptionist";

type Raw = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
// Written out here (not imported) so this file has only type imports and a plain Node test can load it.
const NOT_SET_UP: ReceptionistSettings = { exists: false, ownerAllowed: false, enabled: false, greetingName: "", handoffNumber: "", urgentKeywords: [], monthlyMinuteCap: 0, perCallSeconds: 300 };
const STATUSES = ["active", "finished", "blocked", "unknown_end"] as const;

export function parseCall(row: Raw): ReceptionistCall {
  const status = STATUSES.find((item) => item === row.status) ?? "finished";
  return {
    id: text(row.id), startedAt: text(row.started_at), status, outcome: typeof row.outcome === "string" ? row.outcome : null,
    durationSeconds: typeof row.duration_seconds === "number" ? row.duration_seconds : null, billedMinutes: typeof row.billed_minutes === "number" ? row.billed_minutes : null,
    summary: typeof row.summary === "string" ? row.summary : null, hasLead: typeof row.lead_id === "string", hasBookingRequest: typeof row.booking_request_id === "string",
  };
}

export function createReceptionistGateway(supabase: SupabaseClient): ReceptionistGateway {
  return {
    async load(): Promise<ReceptionistState> {
      const usageResult = await supabase.rpc("client_my_receptionist_usage");
      if (usageResult.error) throw new Error(usageResult.error.message);
      const usage = (usageResult.data && typeof usageResult.data === "object" ? usageResult.data : {}) as Raw;
      const settingsResult = await supabase.from("receptionist_settings")
        .select("owner_allowed, enabled, greeting_name, handoff_number, urgent_keywords, monthly_minute_cap, per_call_limit_seconds").maybeSingle();
      if (settingsResult.error) throw new Error(settingsResult.error.message);
      const callsResult = await supabase.from("receptionist_calls")
        .select("id, started_at, status, outcome, duration_seconds, billed_minutes, summary, lead_id, booking_request_id").order("started_at", { ascending: false }).limit(25);
      if (callsResult.error) throw new Error(callsResult.error.message);
      const s = settingsResult.data as Raw | null;
      return {
        settings: s ? {
          exists: true, ownerAllowed: s.owner_allowed === true, enabled: s.enabled === true, greetingName: text(s.greeting_name), handoffNumber: text(s.handoff_number),
          urgentKeywords: Array.isArray(s.urgent_keywords) ? (s.urgent_keywords as unknown[]).filter((w): w is string => typeof w === "string") : [],
          monthlyMinuteCap: num(s.monthly_minute_cap), perCallSeconds: num(s.per_call_limit_seconds) || 300,
        } : NOT_SET_UP,
        usage: { minutesUsed: num(usage.minutes_used), monthlyMinuteCap: num(usage.monthly_minute_cap), callsThisMonth: num(usage.calls_this_month) },
        calls: ((callsResult.data as Raw[] | null) ?? []).map(parseCall),
      };
    },
    async save(input) {
      const result = await supabase.rpc("client_update_my_receptionist", {
        target_enabled: input.enabled, target_greeting_name: input.greetingName, target_handoff_number: input.handoffNumber, target_keywords: input.urgentKeywords,
      });
      if (result.error) throw new Error(result.error.message);
      const data = (result.data && typeof result.data === "object" ? result.data : {}) as Raw;
      return data.ok === true ? { ok: true } : { ok: false, reason: text(data.reason) };
    },
  };
}
