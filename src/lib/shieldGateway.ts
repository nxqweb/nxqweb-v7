// Reads the Shield numbers for the signed-in client. If the full read is not there yet or fails, it falls back to what the portal could always read, so the
// "stopped" counts and the 30-day numbers are then missing (the screen says so) instead of the whole page failing.
import { shieldFromHealth, shieldFromOverview, type ShieldData } from "./shieldView";
import { supabase } from "./supabaseClient";

export type ShieldResult = { state: "ready"; data: ShieldData } | { state: "signed_out" } | { state: "failed" };

export async function loadShield(): Promise<ShieldResult> {
  if (!supabase) return { state: "failed" };
  try {
    const session = await supabase.auth.getSession();
    if (!session.data.session) return { state: "signed_out" };
    const overview = await supabase.rpc("get_my_shield");
    const full = overview.error ? null : shieldFromOverview(overview.data);
    if (full) return { state: "ready", data: full };
    const [health, restore, domain] = await Promise.all([
      supabase.rpc("current_client_operational_health"),
      supabase.from("project_restore_points").select("created_at", { count: "exact" }).eq("status", "verified").order("created_at", { ascending: false }).limit(1),
      supabase.from("client_domains").select("domain_name,automation_state,ssl_status").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (health.error) return { state: "failed" };
    const points = restore.error ? null : { count: restore.count ?? 0, latestAt: restore.data?.[0]?.created_at ?? null };
    return { state: "ready", data: shieldFromHealth(health.data, points, domain.error ? null : domain.data) };
  } catch {
    return { state: "failed" };
  }
}

export const shieldTime = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
