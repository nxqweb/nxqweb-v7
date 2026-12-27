import { backupLine, type BackupHeartbeat } from "./backupStatus";
import { legalReviewComplete } from "./legalContent";
import type { OpenCheck, OpenFacts, PlanLinks } from "./readyToOpen";
import { supabase } from "./supabaseClient";
import { mySteps } from "./twoStep";

const TICKS = "terium-ready-to-open";
export function readTicks(): string[] {
  try { const saved: unknown = JSON.parse(window.localStorage.getItem(TICKS) ?? "[]"); return Array.isArray(saved) ? saved.filter((key): key is string => typeof key === "string") : []; } catch { return []; }
}
export function saveTicks(ticks: string[]): void { try { window.localStorage.setItem(TICKS, JSON.stringify(ticks)); } catch { /* the tick lasts until the page is closed */ } }

type Rows = { data: unknown; error: unknown };
const settled = async (ask: PromiseLike<Rows>): Promise<Rows> => { try { return await ask; } catch (error) { return { data: null, error }; } };

// Reads everything side by side. One thing that cannot be read never hides the others.
export async function readOpenFacts(): Promise<Omit<OpenFacts, "ticks">> {
  const server = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, "");
  const base = { host: window.location.hostname, functionsUrl: server ? `${server}/functions/v1` : "", legalApproved: legalReviewComplete as boolean };
  if (!supabase) return { ...base, links: null, stripeHeard: null, checks: null, backup: "waiting", twoStep: null };
  const worker = (key: string) => supabase!.from("automation_worker_heartbeats").select("status,last_success_at,last_error,metadata").eq("worker_key", key).maybeSingle();
  const [links, stripe, checks, backup, steps] = await Promise.all([
    settled(supabase.rpc("owner_plan_payment_settings")), settled(worker("ingest-stripe-webhook")),
    settled(supabase.from("launch_readiness_checks").select("check_key,required,status,evidence")),
    settled(worker("run-nightly-backup")),
    mySteps().catch(() => null),
  ]);
  return {
    ...base,
    links: links.error || !links.data ? null : (links.data as PlanLinks),
    stripeHeard: stripe.error ? null : Boolean((stripe.data as BackupHeartbeat | null)?.last_success_at),
    checks: checks.error || !Array.isArray(checks.data) ? null : (checks.data as OpenCheck[]),
    backup: backupLine(backup.error ? undefined : (backup.data as BackupHeartbeat | null), new Date()).tone,
    twoStep: steps ? steps.length > 0 : null,
  };
}
