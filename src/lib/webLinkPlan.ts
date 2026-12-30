// Buying Terium Web Link (docs/WEB_LINK.md): a company asks for a number of jobs, the owner answers with a price in words and a payment link, the company pays, the owner opens the jobs.
// Pure rules, for the company's page and the owner's page. There is no price in here and none on any page: it stands in the owner's answer and on the payment page.
import { orderPaymentHref } from "./paymentLinks.ts";
import { isPlanPaymentLink } from "./planPayment.ts";
import { dayOf, dayWords } from "./webLink.ts";

export type LinkPlan = {
  jobs_allowed: number; jobs_running: number; asked: { jobs: number; note: string | null; at: string } | null; offer: { jobs: number; words: string; url: string | null; at: string } | null;
  said_paid_at: string | null; stop_asked_at: string | null; reference: string;
};
export type LinkWaiting = {
  id: string; name: string; trade: string | null; jobs_allowed: number; jobs_running: number; email: string | null; asked_jobs: number | null; asked_note: string | null; asked_at: string | null;
  offer_jobs: number | null; offer_words: string | null; offer_url: string | null; offered_at: string | null; said_paid_at: string | null; stop_asked_at: string | null;
};
export type LinkCompanyRow = { id: string; name: string; trade: string | null; jobs_allowed: number; jobs_running: number; people: number; since: string | null; created_at: string };
export type OwnerLinkView = { on: boolean; total: number; paying: number; waiting: LinkWaiting[]; companies: LinkCompanyRow[] };

export const planSizes = [3, 10] as const; // bigger ones are typed in
export const jobsWords = (jobs: number) => (jobs === 1 ? "1 job" : `${jobs} jobs`);

export const onDay = (when: string, now = new Date()) => dayWords(dayOf(new Date(when)), dayOf(now));

export type PlanStep = "none" | "asked" | "offer" | "paid";
export const planStep = (plan: LinkPlan): PlanStep => (plan.said_paid_at ? "paid" : plan.offer ? "offer" : plan.asked ? "asked" : "none");

/** What the company has right now, in one or two sentences. */
export function planNow(plan: Pick<LinkPlan, "jobs_allowed" | "jobs_running">): string {
  const running = plan.jobs_running;
  if (!plan.jobs_allowed) return running ? `You have no plan. The ${running === 1 ? "job" : jobsWords(running)} you already run ${running === 1 ? "stays" : "stay"} open until you mark ${running === 1 ? "it" : "them"} as done.` : "You don't run jobs of your own yet. Joining a job you are invited to is free.";
  const over = running > plan.jobs_allowed ? " They all stay open. A new one can start once you are below your number." : "";
  return `You can run ${jobsWords(plan.jobs_allowed)} at the same time. ${running ? `${running} ${running === 1 ? "is" : "are"} running now.` : "None is running yet."}${over}`;
}

/** A whole number of jobs from 1 to 1000, or null. */
export function readJobs(text: string): number | null {
  const clean = text.trim();
  const jobs = /^\d{1,4}$/.test(clean) ? Number(clean) : 0;
  return jobs >= 1 && jobs <= 1000 ? jobs : null;
}
/** The number from the choice on the page: one of the sizes, or what was typed under "more". */
export function askProblem(jobs: number | null, allowed: number): string {
  if (!jobs) return "Choose how many jobs, or type a number from 1 to 1000.";
  return jobs === allowed ? `You can already run ${jobsWords(jobs)} at the same time.` : "";
}

/** The payment page of this offer. The reference says which company the money comes from. */
export function linkPayHref(plan: LinkPlan, email: string | null): string | null {
  const url = plan.offer?.url ?? "";
  return isPlanPaymentLink(url) ? orderPaymentHref("stripe", url, { orderNumber: plan.reference, total: 0, currency: "USD", email }) : null;
}

export function answerProblem(jobs: string, words: string, url: string): string {
  if (!readJobs(jobs)) return "Type how many jobs, from 1 to 1000.";
  if (!words.trim()) return "Write an answer. It is the only place where they read your price before they pay.";
  if (/[<>]/.test(words)) return "The answer can't contain < or >.";
  if (url.trim() && !isPlanPaymentLink(url)) return "A payment link starts with https://buy.stripe.com/. You can also leave it empty.";
  return "";
}

/** What the owner should do next about one waiting company. */
export function waitingWords(row: LinkWaiting): { title: string; tone: "late" | "risk" | "fine" }[] {
  const chips: { title: string; tone: "late" | "risk" | "fine" }[] = [];
  if (row.said_paid_at) chips.push({ title: "Says they paid", tone: "late" });
  else if (row.asked_at) chips.push(row.offered_at ? { title: "Has your offer", tone: "fine" } : { title: "Waits for your price", tone: "risk" });
  if (row.stop_asked_at) chips.push({ title: "Wants to stop", tone: "late" });
  return chips;
}
/** A company that pays for a smaller or bigger plan already: the new payment link starts a second monthly payment, so the first one has to end. */
export const oldPaymentStays = (row: Pick<LinkWaiting, "jobs_allowed" | "asked_at">) => row.jobs_allowed > 0 && Boolean(row.asked_at);
