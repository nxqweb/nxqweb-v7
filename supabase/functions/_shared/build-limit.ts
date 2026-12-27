// The owner's own monthly limit on website builds (/owner/netlify-budget, migration 234). When it is reached a build is not broken, it is early: the job waits and keeps all its tries,
// and the owner gets one open item that says what is going on. Before this a build used up its tries within the hour and stayed failed, also after the new month began.
// The item closes by itself once the client's next build goes through.
type Waiting = { id: string; client_id: string; project_id: string; lock_token?: string | null };
type Answer = PromiseLike<{ data?: unknown; error: { message: string } | null }>;
// The table side of the database client is a long chain of typed steps; only the few used here matter.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = { rpc: (name: string, args: Record<string, unknown>) => Answer; from: (table: string) => any };

export const LIMIT_ITEM = "monthly_build_limit_reached";
const wait = "3 hours";

/** Why the database said no, in plain words. "" when it was something else. */
export function buildLimitReason(message: string): string {
  if (!/NETLIFY_BUDGET_BLOCKER/.test(message)) return "";
  if (/limit reached/i.test(message)) return "This month's website builds are used up.";
  return "Website builds are switched off.";
}

/** true: the job waits now and nothing else has to be done with it. false: this was another problem, or it could not be put on hold. */
export async function waitForBuildLimit(admin: Admin, job: Waiting, workerName: string, message: string): Promise<boolean> {
  const reason = buildLimitReason(message);
  if (!reason) return false;
  const text = `${reason} The update starts by itself when builds are allowed again.`;
  const held = job.lock_token
    ? await admin.rpc("defer_external_automation_job_v2", { target_job_id: job.id, target_lock_token: job.lock_token, worker_name: workerName, target_reason: text, retry_after: wait })
    : await admin.rpc("defer_external_provider_billing_job", { target_job_id: job.id, worker_name: workerName, target_error: text, retry_after: wait });
  if (held.error) { console.error("Could not put the build on hold", held.error.message); return false; }
  const open = await admin.from("automation_escalations").select("id").eq("client_id", job.client_id).eq("escalation_type", LIMIT_ITEM).in("status", ["open", "acknowledged"]).limit(1);
  if (!open.error && !open.data?.length) {
    const saved = await admin.from("automation_escalations").insert({
      client_id: job.client_id, project_id: job.project_id, automation_job_id: job.id, escalation_type: LIMIT_ITEM, severity: "high",
      title: "A website update is waiting",
      summary: `${reason} It goes on by itself in the new month, or sooner when you allow more builds under Netlify build limit.`,
      details: { job_id: job.id, worker: workerName },
    });
    if (saved.error) console.error("Could not tell the owner about the build limit", saved.error.message);
  }
  return true;
}

/** After a build job went through: the open item has done its work. A problem here never fails the build. */
export async function buildLimitOver(admin: Admin, job: Waiting): Promise<void> {
  try {
    const closed = await admin.from("automation_escalations").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("client_id", job.client_id).eq("escalation_type", LIMIT_ITEM).in("status", ["open", "acknowledged"]);
    if (closed.error) console.error("Could not close the build limit item", closed.error.message);
  } catch (error) { console.error("Could not close the build limit item", error instanceof Error ? error.message : "unknown"); }
}
