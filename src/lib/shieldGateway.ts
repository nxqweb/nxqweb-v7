// Reads the Shield numbers for the signed-in client. Until draft 40 is a real, applied migration this uses what the portal can already read, so the
// "stopped" counts and the 30-day numbers are missing (the screen says so). docs/drafts/patches/40_shield_counts.patch adds the full read.
import { shieldFromHealth, type ShieldData } from "./shieldView";
import { supabase } from "./supabaseClient";

export type ShieldResult = { state: "ready"; data: ShieldData } | { state: "signed_out" } | { state: "failed" };

export async function loadShield(): Promise<ShieldResult> {
  if (!supabase) return { state: "failed" };
  try {
    const session = await supabase.auth.getSession();
    if (!session.data.session) return { state: "signed_out" };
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
