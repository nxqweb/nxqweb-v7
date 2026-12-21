// What the form check's answer means for the visitor. Pure, no network.
export type GuardAnswer = { allowed: true; pass: string | null } | { allowed: false; message: string };

export const tooManyMessage = "There has been a lot sent from your connection. Please try again later, or contact the business directly.";
export const notConfirmedMessage = "We could not confirm this was sent by a person. Please reload the page and try again.";

// Only a clear "no" from the check stops a visitor. No answer, or one that makes no sense, lets the form through.
export function readGuardAnswer(data: unknown): GuardAnswer {
  const answer = data && typeof data === "object" ? data as Record<string, unknown> : {};
  if (answer.allowed === false && answer.reason === "too_many") return { allowed: false, message: tooManyMessage };
  if (answer.allowed === false && answer.reason === "not_confirmed") return { allowed: false, message: notConfirmedMessage };
  return { allowed: true, pass: typeof answer.pass === "string" && /^[0-9a-f]{64}$/.test(answer.pass) ? answer.pass : null };
}

// The database's own refusals (migration 323), in the same words, for the checkout and booking message filters.
export const connectionLimitPattern = /from your connection (in the last hour|today)/i;
export const notConfirmedPattern = /could not confirm this was sent by a person/i;
