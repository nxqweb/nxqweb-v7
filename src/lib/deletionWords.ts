// What the client and the owner read about a deletion. Words only; asking for one is in dataDeletion.ts.
export type DeletionRequest = { id: string; request_type: string; status: string; due_at: string | null };
export type OwnerDeletion = {
  id: string; code: string; status: string; erase_after: string | null; reason: "asked" | "left"; business_name: string | null; still_paying: boolean; problem: string | null;
  by_hand: { websites?: { netlify_site_id?: string; github?: string; address?: string }[]; stripe_customer?: string | null } | null;
};
export type OwnerDeletions = { enabled: boolean; left_after_days: number | null; requests: OwnerDeletion[] };

export const longDay = (when: string) => new Date(when).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });

// The one that is running, if any. A request that never got confirmed counts as none: the client simply confirms now.
export function runningDeletion(requests: DeletionRequest[]): DeletionRequest | null {
  return requests.find((request) => request.request_type === "delete" && (request.status === "queued" || request.status === "processing")) ?? null;
}

// What still has to be removed in other services, in plain words.
export function stepsByHand(item: OwnerDeletion): string[] {
  const steps: string[] = [];
  for (const site of item.by_hand?.websites ?? []) {
    if (site.netlify_site_id) steps.push(`Netlify: delete the website ${site.address || site.netlify_site_id}`);
    if (site.github) steps.push(`GitHub: delete ${site.github}`);
  }
  if (item.by_hand?.stripe_customer) steps.push(`Stripe: delete customer ${item.by_hand.stripe_customer}`);
  return steps;
}

export function deletionLine(item: OwnerDeletion, enabled: boolean, now: Date): string {
  if (item.status === "completed") return "Deleted. These are left to remove by hand:";
  if (item.status === "submitted" || item.status === "identity_check") return "Asked, but not confirmed with their password yet. They can confirm on their Security and privacy page.";
  if (item.status === "processing") return item.problem ? `Started, not finished: ${item.problem}` : "Being deleted right now.";
  const day = item.erase_after ? longDay(item.erase_after) : "the day is not set";
  const due = Boolean(item.erase_after && new Date(item.erase_after) <= now);
  if (item.still_paying) return `Planned for ${day}. They still have a plan, so nothing is deleted. Cancel their payment first.`;
  if (!enabled) return due ? `Was due on ${day}, but deleting is switched off.` : `Planned for ${day}. Deleting is switched off, so it will not happen yet.`;
  return due ? "Due now. It runs tonight." : `Will be deleted after ${day}.`;
}
