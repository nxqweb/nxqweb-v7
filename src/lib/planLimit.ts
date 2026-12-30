// The "this is not part of your monthly plan" window (src/components/PlanLimitDialog.tsx), for every AI feature: what it says, and the message that asks the team for more.
// Nothing is ever charged from here. Until extra AI can be bought in the portal, the client asks and the team answers with a price first.
import type { UsageDb } from "./accountUsage";

export type LimitKind = "month" | "feature" | "design_changes" | "design_done";
export type LimitFacts = { startsAgain: string; priceCents: number | null };
export const NO_LIMIT_FACTS: LimitFacts = { startsAgain: "", priceCents: null };

const day = (value: string) => new Date(value).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
export async function readLimitFacts(db: UsageDb | null): Promise<LimitFacts> {
  try {
    const got = await db?.rpc("get_my_ai_allowance");
    const d = (!got || got.error ? {} : got.data ?? {}) as Record<string, unknown>;
    return {
      startsAgain: typeof d.starts_again === "string" && !Number.isNaN(Date.parse(d.starts_again)) ? day(d.starts_again) : "",
      priceCents: typeof d.pack_price_cents === "number" && Number.isInteger(d.pack_price_cents) && d.pack_price_cents > 0 ? d.pack_price_cents : null,
    };
  } catch { return NO_LIMIT_FACTS; }
}

export function limitWords(kind: LimitKind, facts: LimitFacts): { title: string; lines: string[]; ask: string; later: string } {
  const back = facts.startsAgain ? `It starts again on ${facts.startsAgain}.` : "It starts again with your next plan month.";
  const price = facts.priceCents ? `Going on now costs $${(facts.priceCents / 100).toFixed(facts.priceCents % 100 ? 2 : 0)} once, on top of your plan.` : "You can go on now for a one-time price on top of your plan. We tell you the price first.";
  const promise = "Nothing is charged until you say yes. Everything you made so far is kept.";
  const later = facts.startsAgain ? `Wait until ${facts.startsAgain}` : "Not now";
  if (kind === "design_changes") return { title: "More changes are not part of your plan", lines: ["You used all the design changes that come with your website.", "You can keep the design as it is now, or ask us for more changes. We tell you the price first.", promise], ask: "Ask for more changes", later: "Keep it as it is" };
  if (kind === "design_done") return { title: "More designs are not part of your plan", lines: ["You used all the design work that comes with your website.", "Ask us, and a person looks at what you want. If it costs extra, we tell you the price first.", promise], ask: "Ask your team", later: "Not now" };
  const first = kind === "feature" ? "You used this month's share of AI for this. Other AI features on your plan still work." : "You used all the AI that comes with your plan this month.";
  return { title: "This is not covered by your monthly fee", lines: [`${first} ${back}`, price, promise], ask: "Ask for extra AI", later };
}

const ABOUT: Record<LimitKind, string> = { month: "Extra AI this month", feature: "Extra AI this month", design_changes: "More design changes", design_done: "More design work" };
export const MAX_LIMIT_NOTE = 600;
export const limitRequest = (kind: LimitKind, feature: string, note = "") => [`[Extra AI request] ${ABOUT[kind]}`, `For: ${feature}`, ...(note.trim() ? ["", note.trim().slice(0, MAX_LIMIT_NOTE)] : []), "", "Please tell me the price first. I have not agreed to pay anything yet."].join("\n");
