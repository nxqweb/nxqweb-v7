// What on the Exception Center really needs the owner, and what only looks like it. Pure rules; ownerExceptionsRead.ts does the reading, for that page and for the number on the owner home.
export type ExceptionItem = {
  source: "maintenance" | "automation" | string;
  id: string;
  client_id: string;
  project_id?: string | null;
  business_name?: string | null;
  severity: string;
  status: string;
  title: string;
  summary: string;
  type: string;
  execution_target?: string;
  attempts?: number;
  max_attempts?: number;
  created_at?: string;
};
export type SortedExceptions = { act: ExceptionItem[]; waiting: ExceptionItem[]; tests: ExceptionItem[] };

// These two escalation types repeat something the page already lists: a job that used up its tries is in the job list for as long as it is stuck (its alarm stays open even after
// the job was cancelled or went through), and a dispatch outage comes from its own list.
export const REPEATED_ESCALATIONS = ["automation_job_exhausted", "internal_edge_dispatch_network_unreachable"] as const;

const priority: Record<string, number> = { critical: 0, high: 1, warning: 2, info: 3 };
const byUrgency = (a: ExceptionItem, b: ExceptionItem) => (priority[a.severity] ?? 9) - (priority[b.severity] ?? 9);

// tests: made-up test clients. waiting: nothing for the owner to press, it goes on by itself when the client pays or the next check passes.
export function sortExceptions(items: ExceptionItem[], testClients: ReadonlySet<string>): SortedExceptions {
  const sorted: SortedExceptions = { act: [], waiting: [], tests: [] };
  for (const item of [...items].sort(byUrgency)) {
    if (testClients.has(item.client_id)) sorted.tests.push(item);
    else if (item.status === "waiting_on_billing" || (item.source === "maintenance" && !["high", "critical"].includes(item.severity))) sorted.waiting.push(item);
    else sorted.act.push(item);
  }
  return sorted;
}
