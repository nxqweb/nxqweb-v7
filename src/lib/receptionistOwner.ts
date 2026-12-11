// Owner-side helpers for the receptionist health page (/owner/receptionist). Plain functions so a test can check them. Nothing here talks to a phone or a provider.
export type OwnerCall = { clientId: string; status: string; outcome: string | null; startedAt: string; billedMinutes: number | null };
export type OwnerLedgerRow = { clientId: string; month: string; minutesBilled: number };
export type OwnerClient = { id: string; businessName: string; status: string; qaOnly: boolean };

// A client that can never have a receptionist (the database refuses too): test clients and denied, archived or dormant ones.
export const eligibleForReceptionist = (client: Pick<OwnerClient, "status" | "qaOnly">) => !client.qaOnly && !["denied", "archived", "dormant"].includes(client.status);

export type HealthSummary = { callsToday: number; callsThisMonth: number; minutesThisMonth: number; failed: number; blocked: number; unknownEnd: number; stillActive: number };
// "Today" and "this month" are in UTC, like the database's month column.
export function summarizeHealth(calls: OwnerCall[], ledger: OwnerLedgerRow[], now: Date): HealthSummary {
  const day = now.toISOString().slice(0, 10); const month = `${now.toISOString().slice(0, 7)}-01`;
  const out: HealthSummary = { callsToday: 0, callsThisMonth: 0, minutesThisMonth: 0, failed: 0, blocked: 0, unknownEnd: 0, stillActive: 0 };
  for (const call of calls) {
    if (call.startedAt.slice(0, 10) === day) out.callsToday += 1;
    if (call.startedAt.slice(0, 7) === month.slice(0, 7)) out.callsThisMonth += 1;
    if (call.outcome === "error") out.failed += 1;
    if (call.status === "blocked") out.blocked += 1;
    if (call.status === "unknown_end") out.unknownEnd += 1;
    if (call.status === "active") out.stillActive += 1;
  }
  for (const row of ledger) if (row.month.slice(0, 10) === month) out.minutesThisMonth += row.minutesBilled;
  return out;
}
// Things the owner should look at, in plain words. A stuck call keeps its cost reservation until the owner checks the provider's usage page.
export function needsAttention(summary: HealthSummary): string[] {
  const items: string[] = [];
  if (summary.unknownEnd > 0) items.push(`${summary.unknownEnd} call(s) ended without a final event. Their cost reservation is deliberately still held: check the provider's usage page, then settle them.`);
  if (summary.failed > 0) items.push(`${summary.failed} call(s) ended with an error.`);
  return items;
}
export const maskNumber = (number: string) => (number.length > 4 ? `ending ${number.slice(-4)}` : "");
export function capProblem(text: string): string {
  if (!/^\d{1,6}$/.test(text.trim())) return "Use a whole number of minutes, for example 120.";
  const value = Number(text); return value > 100000 ? "The most that can be set is 100000 minutes." : "";
}
export function perCallProblem(text: string): string {
  if (!/^\d{1,5}$/.test(text.trim())) return "Use a whole number of seconds, between 30 and 1800.";
  const value = Number(text); return value < 30 || value > 1800 ? "Use between 30 and 1800 seconds." : "";
}
