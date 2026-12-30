// What may interrupt a client on their portal home: only a real problem with paying or with the website. Everything fine, or still being set up, says nothing here.
// Pure, tested in scripts/test-home-next-step.mjs.
export type HomeWarning = { tone: "warning" | "danger"; title: string; detail: string; href: string; label: string };

const billingWords: Record<string, Pick<HomeWarning, "tone" | "title" | "detail">> = {
  past_due: { tone: "warning", title: "Your payment is late", detail: "Your website keeps running while you sort it out." },
  freeze_review: { tone: "warning", title: "Your payment is still open", detail: "The extra time to pay has passed. Nothing is switched off by itself; a person looks at it first." },
  frozen: { tone: "danger", title: "Your service is paused", detail: "New work on your website waits until the open payment is settled." },
};
const healthWords: Record<string, Pick<HomeWarning, "tone" | "title" | "detail">> = {
  needs_attention: { tone: "danger", title: "We found a problem with your website", detail: "We are already on it. You do not have to do anything." },
  watching: { tone: "warning", title: "We are keeping an eye on something", detail: "One of our checks looked off. We tell you if it needs you." },
};

// alreadyOnTop: where the card above already sends the client, so the same problem is never said twice.
export function homeWarnings(input: { billing: string | null; health: string | null; alreadyOnTop: string }): HomeWarning[] {
  const out: HomeWarning[] = [];
  const billing = input.billing ? billingWords[input.billing] : undefined;
  if (billing && input.alreadyOnTop !== "/client/billing") out.push({ ...billing, href: "/client/billing", label: "Open billing" });
  const health = input.health ? healthWords[input.health] : undefined;
  if (health) out.push({ ...health, href: "/client/health", label: "See what we found" });
  return out;
}
