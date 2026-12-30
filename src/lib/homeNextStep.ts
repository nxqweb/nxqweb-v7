// The one card on top of the client's portal home: what happens now, in plain words, and at most one main button. It only turns the launch journey (which the database
// decides) into words; it never decides a stage by itself. Pure, tested in scripts/test-home-next-step.mjs.
import type { ClientLaunchJourney } from "./clientJourney";

export const HOME_STAGES = ["Tell us", "We check it", "We build it", "Live"] as const;
export type HomeStageState = "done" | "now" | "next";
export type HomeNextStep = {
  kicker: string;
  title: string;
  detail: string;
  yourTurn: boolean;
  button: { label: string; href: string; outside: boolean } | null;
  stages: { label: string; state: HomeStageState }[];
};

const stageNumber: Record<string, number> = { setup: 0, review: 1, plan: 2, build: 2, launch: 2, paused: 2, care: 3 };

// While Terium has the work, these say it plainly. The database's own sentences are written for the full journey page and for the team.
const ourTurn: Record<string, { title: string; detail: string }> = {
  review: { title: "We are checking what you sent", detail: "We have everything. You do not have to do anything now. If we need one more detail, it shows up right here." },
  plan: { title: "We are planning your website", detail: "Your setup is approved. We are turning your answers into the plan for your site." },
  build: { title: "We are building your website", detail: "We build and test it first. Nothing goes online until it is ready." },
  launch: { title: "Final checks before you go live", detail: "Your website is built. We are doing the last checks before it goes online." },
  care: { title: "Your website is live", detail: "We keep watching it. If something needs you, it shows up right here." },
};

// Only a normal web address becomes a button; anything else shows no button at all.
export function websiteLink(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch { return null; }
}

// A finished website waits for the client's look (or is being changed after it): that card says so itself, and a cancelled plan has its own notice. "No action needed" on top of either would be wrong.
export type HomeFacts = { cancelled?: boolean; lookOpen?: boolean };

// Null = nothing to show here: the setup itself is still open, and the request card right below is the next step then. A stopped project has its own notice.
export function homeNextStep(journey: ClientLaunchJourney | null, websiteAddress: unknown, facts: HomeFacts = {}): HomeNextStep | null {
  if (facts.cancelled || facts.lookOpen) return null;
  if (!journey || journey.stage_key === "setup" || journey.stage_key === "stopped") return null;
  const at = stageNumber[journey.stage_key];
  if (at === undefined) return null;
  const live = journey.stage_key === "care";
  const stages = HOME_STAGES.map((label, index) => ({ label, state: (index < at || live ? "done" : index === at ? "now" : "next") as HomeStageState }));
  if (journey.next_action.owner === "client") {
    const { title, detail, href } = journey.next_action;
    return { kicker: "Your next step", title, detail, yourTurn: true, button: href === "/client" ? null : { label: href === "/client/billing" ? "Open billing" : href === "/client/domain" ? "Show me the steps" : "Open", href, outside: false }, stages }; // a button never leads to the page it is on
  }
  const words = ourTurn[journey.stage_key] ?? { title: journey.stage_title, detail: journey.stage_detail };
  const address = live ? websiteLink(websiteAddress) : null;
  return { kicker: live ? "All good" : "We are on it", ...words, yourTurn: false, button: address ? { label: "Open my website", href: address, outside: true } : null, stages };
}
