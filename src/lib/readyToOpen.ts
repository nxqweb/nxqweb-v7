import { isPlanPaymentLink, isTestPaymentLink } from "./planPayment.ts";

// What still stands between today and the first real client, for /owner/ready-to-open. Pure rules, no reading. It only says "done" for things it was shown;
// what no page can see (a contract, a paid plan somewhere else) is the owner's own tick, kept in their browser.
export type PlanLinks = { starter_url?: unknown; growth_url?: unknown; intelligence_url?: unknown };
export type OpenCheck = { check_key: string; required: boolean; status: string; evidence?: unknown };
export type OpenFacts = {
  host: string;
  functionsUrl: string; // "" when the page does not know its own server address
  links: PlanLinks | null; // null: could not be read
  stripeHeard: boolean | null; // a Stripe message with a good signature arrived (test or real, the page cannot tell which)
  checks: OpenCheck[] | null;
  backup: "good" | "bad" | "waiting";
  twoStep: boolean | null;
  legalApproved: boolean;
  ticks: readonly string[];
};
export type OpenStep = { text: string; href?: string; names?: readonly string[]; put?: Readonly<Record<string, string>> }; // put: what goes into the box of each name
export type OpenItem = {
  key: string; title: string; why: string; money: boolean;
  state: "done" | "started" | "missing" | "unknown";
  now: string; // what the page sees right now
  tick?: string; // the words of the owner's own tick, only where the page cannot see it
  steps: OpenStep[];
  later?: boolean; // an extra: nothing on it stands between today and the first client
};

const SECRETS = "https://supabase.com/dashboard/project/_/functions/secrets";
export const planPaymentEvents = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "invoice.paid", "invoice.payment_failed", "invoice.payment_action_required", "invoice.created", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "charge.refunded", "charge.dispute.created"] as const;
export const aiSecretNames = ["NXQ_AI_MODEL_PROVIDER_TOKEN"] as const; // the key is enough for Claude; the other settings of the switch are for an AI of our own (docs/AI_SWITCH.md)

// A draft function reads them (docs/drafts/functions/receptionist-call-webhook).
export const receptionistSecrets = {
  NXQ_RECEPTIONIST_PROVIDER_KEY: "Telnyx's API key", NXQ_RECEPTIONIST_WEBHOOK_SECRET: "Telnyx's public key, it stands next to the API keys", NXQ_RECEPTIONIST_AI_KEY: "the Claude key for calls",
  NXQ_RECEPTIONIST_PROVIDER: "the word telnyx", NXQ_RECEPTIONIST_PORTAL_URL: "the address clients log in at", NXQ_RECEPTIONIST_ESTIMATED_CENTS_PER_MINUTE: "the most a minute may cost, in cents, like 10",
} as const;

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const ownAddress = (host: string) => host !== "" && !/(^|\.)netlify\.app$|^localhost$|^127\.|^\[/.test(host);

function linksLine(links: PlanLinks | null): { some: boolean; text: string } {
  if (!links) return { some: false, text: "Your payment links could not be read." };
  const all = [links.starter_url, links.growth_url, links.intelligence_url].map((link) => (typeof link === "string" ? link : ""));
  const real = all.filter((link) => isPlanPaymentLink(link) && !isTestPaymentLink(link)).length;
  const test = all.filter(isTestPaymentLink).length;
  if (real === all.length) return { some: true, text: "All three plans have a real payment link." };
  if (real + test === 0) return { some: false, text: "No plan has a payment link yet." };
  return { some: true, text: `${real} of 3 plans have a real payment link${test ? `, ${test} ${test === 1 ? "has" : "have"} a test link` : ""}.` };
}

export function openItems(facts: OpenFacts): OpenItem[] {
  const check = (key: string) => facts.checks?.find((row) => row.check_key === key);
  const endpoint = (name: string) => (facts.functionsUrl ? `${facts.functionsUrl}/${name}` : `your server address, ending in /functions/v1/${name}`);
  const links = linksLine(facts.links);
  const ai = check("business_build_plan_ai_ready");
  const aiKey = record(record(ai?.evidence).adapter_metadata).provider_configured === true;
  const mailWorks = check("notification_pipeline_ready")?.status === "ready";
  const needed = (facts.checks ?? []).filter((row) => row.required);
  const green = needed.filter((row) => row.status === "ready").length;
  const own = ownAddress(facts.host);

  const items: OpenItem[] = [
    {
      key: "address", title: "Your own web address", money: true, state: own ? "done" : "missing",
      why: "Clients should see your own address, and emails need it too.",
      now: own ? `This page runs on ${facts.host}.` : `This page still runs on ${facts.host || "a test address"}.`,
      steps: [
        { text: "Buy the address. A normal .com is enough." },
        { text: "In Netlify, open your site, then Domain management, then Add a domain.", href: "https://app.netlify.com" },
        { text: "Tell Claude the address, so sign-in and email links use it." },
      ],
    },
    {
      key: "hosting", title: "Paid hosting and database", money: true, state: "unknown", tick: "Both are on a paid plan",
      why: "The free database has no backups, and the free hosting stops every site when its credits run out.",
      now: "This page can't see your plans there.",
      steps: [
        { text: "Supabase: Organization, then Billing, then the Pro plan.", href: "https://supabase.com/dashboard/org/_/billing" },
        { text: "Netlify: Team settings, then Billing. Turn on auto recharge too.", href: "https://app.netlify.com" },
      ],
    },
    {
      key: "live-copy", title: "A separate copy for real clients", money: true, state: "unknown", tick: "The live copy is running and checked",
      why: "Testing must never touch a paying client. This copy is the test one.",
      now: "This page can't see other copies.",
      steps: [{ text: "Tell Claude you are ready. It builds the copy step by step, and you approve every part." }],
    },
    {
      key: "email", title: "Emails from your own address", money: false, state: mailWorks ? "started" : "missing", tick: "Both kinds of email arrive from my own address",
      why: "Without this a new client may never get the \"confirm your account\" email.",
      now: mailWorks ? "An email went out in the last 30 days. Check that the sender is your own address." : "No email went out in the last 30 days.",
      steps: [
        { text: "Resend: add your web address under Domains and copy the records it shows.", href: "https://resend.com/domains" },
        { text: "Supabase, Edge Functions, Secrets: the Resend key, your sender address, and true to switch it on.", href: SECRETS, names: ["NXQ_RESEND_API_KEY", "NXQ_NOTIFICATION_FROM_EMAIL", "NXQ_EMAIL_NOTIFICATIONS_ENABLED"] },
        { text: "Supabase, Authentication, Emails, SMTP: the same sender for sign-up emails.", href: "https://supabase.com/dashboard/project/_/auth/smtp" },
        { text: "Test it with an address that is not on your Supabase team." },
      ],
    },
    {
      key: "ai", title: "Claude AI key", money: true, state: ai?.status === "ready" ? "done" : aiKey ? "started" : "missing",
      why: "It writes the website plans and sorts change requests. Without it you do those by hand with copy and paste.",
      now: ai?.status === "ready" ? "The key works, a real plan was written with it." : aiKey ? "A key is in, but it has not written a real plan yet." : "No key is in yet.",
      steps: [
        { text: "Claude Console: make a key and set a monthly limit first.", href: "https://platform.claude.com/settings/keys" },
        { text: "Supabase, Edge Functions, Secrets: only the key. Claude is picked by itself, with a fitting model for each job.", href: SECRETS, names: aiSecretNames },
        { text: "Tell Claude the key is in (never the key itself). It starts one test and reads the result." },
      ],
    },
    {
      key: "stripe", title: "Stripe, so clients can pay you", money: false,
      state: links.some || facts.stripeHeard ? "started" : "missing", tick: "A real payment arrived and shows on my Billing page",
      why: "Clients pay the first month before their website is built.",
      now: `${links.text} ${facts.stripeHeard === null ? "The connection to Stripe could not be read." : facts.stripeHeard ? "Stripe messages arrive here." : "Nothing has arrived from Stripe yet."}`,
      steps: [
        { text: "Stripe, Payment links: one monthly link per plan, with \"Limit customers to one subscription\" on.", href: "https://dashboard.stripe.com/payment-links" },
        { text: "Paste the three links on your Billing page.", href: "/owner/billing" },
        { text: `Stripe, Webhooks: add ${endpoint("ingest-stripe-webhook")} with these events.`, href: "https://dashboard.stripe.com/webhooks", names: planPaymentEvents },
        { text: "Supabase, Edge Functions, Secrets: the Stripe key, the webhook's signing secret, and true for the last two once you take real money.", href: SECRETS, names: ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "NXQ_BILLING_ENABLED", "NXQ_STRIPE_LIVE_MODE_ENABLED"] },
        { text: "Do all of it in Stripe's test mode first, then once more for real." },
      ],
    },
    {
      key: "legal", title: "Terms and privacy", money: true, state: facts.legalApproved ? "done" : "missing",
      why: "Both pages still say \"draft\" until a lawyer has read them.",
      now: facts.legalApproved ? "The final words are on the site." : "The pages are still marked as a draft.",
      steps: [{ text: "Read what is there now.", href: "/terms" }, { text: "Have a lawyer read both pages, then give Claude the changes. The draft note goes away with the next publish." }],
    },
    {
      key: "business", title: "The business itself and sales tax", money: true, state: "unknown", tick: "The business is set up and tax is sorted out",
      why: "Clients pay tax on top of the price, and where you live decides which one.",
      now: "This page can't see that.",
      steps: [{ text: "Ask the lawyer or a tax person which registrations you need before the first client." }, { text: "Stripe, Tax: switch it on for the places you are registered in.", href: "https://dashboard.stripe.com/tax" }],
    },
    {
      key: "protection", title: "Protection", money: false, state: facts.twoStep && facts.backup === "good" ? "done" : facts.twoStep || facts.backup === "good" ? "started" : "missing",
      why: "Your login opens every client's account, and a mistake must be undoable.",
      now: `${facts.twoStep === null ? "Your login steps could not be read." : facts.twoStep ? "Your two-step login is on." : "Your two-step login is off."} ${facts.backup === "good" ? "Last night's backup worked." : facts.backup === "bad" ? "The nightly backup needs a look." : "The nightly backup is not running yet."}`,
      steps: [{ text: "Both are on your Security page.", href: "/owner/security" }],
    },
    {
      key: "checks", title: "The last checks and your OK", money: false, state: needed.length > 0 && green === needed.length ? "done" : green ? "started" : "missing",
      why: "Some test results count for seven days only, so this comes last.",
      now: facts.checks ? `${green} of ${needed.length} checks are green.` : "The checks could not be read.",
      steps: [{ text: "Tell Claude you want to open. It starts the tests, you approve them." }, { text: "See every check, and give your final OK there.", href: "/owner/launch-readiness" }],
    },
    {
      key: "receptionist", title: "AI receptionist", money: true, later: true, state: "unknown", tick: "A real test call worked, start to finish",
      why: "It answers a client's phone, takes messages and writes down appointment wishes. You can open without it.",
      now: "It is built and switched off. It has only had pretend calls.",
      steps: [
        { text: "Tell Claude yes to its database updates, one at a time (60, then 84 for clients' own calendars). Claude then puts the server part and the pages online, still switched off." },
        { text: "Telnyx (the phone company): make an account, add a little money, set a spending limit, and make an API key.", href: "https://portal.telnyx.com" },
        { text: "Claude Console: make a second key, only for calls, with its own monthly limit. Telnyx gets this one, never your main key.", href: "https://platform.claude.com/settings/keys" },
        { text: "Supabase, Edge Functions, Secrets: these six.", href: SECRETS, names: Object.keys(receptionistSecrets), put: receptionistSecrets },
        { text: "Receptionist page: press \"Set up the phone side\". It creates everything else at Telnyx for you.", href: "/owner/receptionist" },
        { text: "Telnyx: buy one number and point it at \"Terium receptionist\". Then type that number in on your Receptionist page, for a test business." },
        { text: "Have a lawyer read the words it opens every call with, and the rules for recording. It records nothing." },
        { text: "Supabase, same place: one more, to switch the calls on. Then switch it on for the test business and call it from a company phone.", href: SECRETS, names: ["NXQ_RECEPTIONIST_ENABLED"], put: { NXQ_RECEPTIONIST_ENABLED: "the word true" } },
        { text: "Clients set the rest up themselves: what it does, their hours, and their calendar. A calendar by link needs no key from you. \"Sign in with Google\" is one more step, free, and can come later: ask Claude." },
      ],
    },
  ];
  return items.map((item) => (item.tick && facts.ticks.includes(item.key) ? { ...item, state: "done", now: "You ticked this one." } : item));
}

export function openHeadline(all: OpenItem[]): { left: number; next: OpenItem | null; text: string } {
  const items = all.filter((item) => !item.later);
  const open = items.filter((item) => item.state !== "done");
  if (!open.length) return { left: 0, next: null, text: "Everything on this list is done. You can open." };
  return { left: open.length, next: open[0], text: `${items.length - open.length} of ${items.length} done. Next: ${open[0].title}.` };
}
