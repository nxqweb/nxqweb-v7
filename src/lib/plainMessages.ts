// The messages the system wrote by itself, in plain words. Old ones stay in the database exactly as they were sent; here they are only shown better: no internal words, the
// company's name of today, and the same automatic reminder once instead of a long row of copies. Words typed by a person are never touched.
// Pure, tested in scripts/test-plain-messages.mjs. When the wording in the database changes, add the new sentence here only if it still needs help.
import { missingKeys, missingWords } from "./missingBuildAnswers.ts";

const reminder = /^Action needed: Complete the missing onboarding information: ([a-z_, ]+)\.$/;
// Newer reminders already read well; this is only how the start of one is recognised.
const newReminder = /^We still need .+ before we can build your website\./;

type Rule = [RegExp, string | ((...found: string[]) => string)];
const rules: Rule[] = [
  [reminder, (_all, list) => { const words = missingWords(missingKeys(list.split(",").map((key) => key.trim()))); return words ? `We still need ${words} before we can build your website. Please send it to us in a message.` : "We still need a few details before we can build your website. Please send us a message."; }],
  [/^Action needed: Please complete your onboarding information\.$/, "We still need a few details before we can build your website. Please send us a message."],
  [/^Your project is approved\. .+ has started your onboarding workflow and will show your next required step in the Client Portal\.$/, "You are approved and we have started. Your next step always shows on your portal home."],
  [/^Your .+ Commerce plan is approved\. We found an existing website at (\S+), so your Commerce setup is ready .+$/, (_all, address) => `Your store plan is approved. We found your website at ${address} and filled in what we could. Open Store to check it and add your products.`],
  [/^Your .+ Commerce plan is approved\. Your Commerce setup workspace is ready\. .+$/, "Your store plan is approved. Open Store to add your first product."],
  [/^.+ needs a few Commerce setup revisions before the storefront build can begin\.$/, "We need a few changes to your store setup before we can go on. Open the setup form in Store."],
  [/^Your Commerce setup is approved and ready for the storefront build phase\.$/, "Your store setup is approved. We take it from here."],
  [/^.+ needs more setup information — (.+?): ([\s\S]+)$/, "We need one more detail from you. $1: $2"],
  [/^Your uploaded file could not be released after security scanning and remains restricted\..*$/, "Our safety check did not clear a file you uploaded, so it stays locked and nobody can open it. Our team knows about it."],
  [/^Your uploaded file passed security scanning and is now available\.$/, "Your uploaded file passed the safety check and is ready to use."],
  [/^Your deletion request was received\. .+ requires identity verification before any destructive account action\.$/, "We got your request to delete your data. Before anything is deleted, we check that it is really you."],
  [/^.+ reviewed your website setup and could not approve it at this time: ([\s\S]+)$/, "We looked at your website setup and could not approve it: $1"],
  [/^.+ paused this change because a safe automated path is not currently available\.$/, "A person on our team looks at this change first."],
  [/^.+ accepted your change request and queued safe automated work\.$/, "Your website change is accepted and will be built."],
  [/^Your requested website change passed its build stage and has a preview\.$/, "Your website change is built and has a preview."],
  [/^Your website change has been published successfully\.$/, "Your website change is live."],
];

function plainSentence(text: string): string {
  const rule = rules.find(([pattern]) => pattern.test(text));
  if (!rule) return text;
  const [pattern, words] = rule;
  return typeof words === "string" ? text.replace(pattern, words) : text.replace(pattern, words);
}

// Only for text the system wrote. The company was called NXQ and NXQX before; both read as the name of today. Web and email addresses are left alone.
export function plainAutomaticText(text: string | null, companyName: string): string {
  return plainSentence((text ?? "").trim()).replace(/(?<![\w@./-])NXQX?(?:[- ]Web)?(?![\w@/-]|\.\w)/g, companyName);
}

type Message = { sender_type: string; message: string; created_at: string };

// website: false for a client who only has a store or a booking page. They got reminders about a website they never bought (stopped by migration 353), so those are not shown.
export function tidyMessages<T extends Message>(messages: T[], options: { website: boolean; companyName: string }): T[] {
  const newest = new Map<string, string>();
  const sameThing = (text: string) => (newReminder.test(text) ? "reminder" : text); // a reminder about two answers and a later one about the last answer are one story
  const plain = messages.map((item) => {
    if (item.sender_type === "client") return item;
    // A person on the team may have typed the rest of what the team sent, so only whole sentences the system fills in are swapped there.
    return { ...item, message: item.sender_type === "system" ? plainAutomaticText(item.message, options.companyName) : plainSentence(item.message) };
  });
  for (const item of plain) if (item.sender_type === "system" && (newest.get(sameThing(item.message)) ?? "") < item.created_at) newest.set(sameThing(item.message), item.created_at);
  return plain.filter((item) => item.sender_type !== "system" || (newest.get(sameThing(item.message)) === item.created_at && (options.website || !newReminder.test(item.message))));
}

type Notice = { subject: string | null; body: string };
export function tidyNotices<T extends Notice>(notices: T[], companyName: string): T[] {
  const seen = new Set<string>();
  return notices.map((item) => ({ ...item, subject: item.subject ? plainAutomaticText(item.subject, companyName) : item.subject, body: plainAutomaticText(item.body, companyName) }))
    .filter((item) => { const key = `${item.subject}\n${item.body}`; if (seen.has(key)) return false; seen.add(key); return true; });
}
