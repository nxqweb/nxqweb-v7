// The words and the two small examples of the page that explains Web Link (/web-link). Rule: only what Web Link does today, tied to the code in scripts/test-web-link-page.mjs. No price, no other company, no promise, and never a word about being approved by anybody.
import { addDays, heldWords, lateChain, type LinkJob, type LinkSide } from "./webLink.ts";

export type Part = { key: string; title: string; body: string };
export const parts: Part[] = [
  { key: "materials", title: "What has to arrive", body: "Every load with how much, when it is needed, who brings it, how far away it is and about when it gets here." },
  { key: "late", title: "Late, and what it holds up", body: "One press says a load is running late. Everybody it touches reads which crew and which date it pushes." },
  { key: "crews", title: "Who shows up when", body: "Crews, how many people, and the next three weeks day by day. With a name and a number to call." },
  { key: "sign", title: "Signed when it came", body: "Who took the delivery, how much came, and what was missing or broken. The company that brought it answers right there." },
  { key: "changes", title: "Yes from both sides", body: "A change with its money and its days counts once both companies said yes. Who said it, and when, stays on record." },
  { key: "fixes", title: "What still has to be fixed", body: "What is wrong, where, who fixes it and by when. Only the company that found it can call it good." },
  { key: "log", title: "A daily log", body: "Weather, people, what got done and what held you up. A few lines every evening, private until you hand them in." },
  { key: "numbers", title: "The week on one page", body: "Who delivers as promised, which dates moved, how many hours were lost. Print it for your boss, or hand a shorter one to your client." },
];

export const steps: Part[] = [
  { key: "login", title: "Make a login", body: "It costs nothing, and you need no website from us. Joining a job somebody invited you to stays free." },
  { key: "plan", title: "Tell us how many jobs you run", body: "Running your own jobs needs a plan. You read the price from us before you pay anything." },
  { key: "invite", title: "Invite the others", body: "You make a link for each company and send it yourself. They open it, make their login and are on the job." },
];

export const straight: Part[] = [
  { key: "track", title: "Do you follow our trucks or our people?", body: "No. Somebody types where a load left and how far it is, and we work out about when it arrives. We always call that an estimate. We read nobody's email either." },
  { key: "messages", title: "Does it send emails or texts about late loads?", body: "Not today. What is late or waiting for you stands at the top of the page when you open it, so agree with each other to look at it every morning." },
  { key: "files", title: "Can we put plans and photos in it?", body: "Not yet. Today it holds words, dates and numbers. We only open files once every upload is checked for viruses first." },
  { key: "contract", title: "Is it our contract?", body: "No. It is a record of what both of you typed and agreed to. Your contract, an accident report or anything the law asks for stays where it is." },
  { key: "limits", title: "Is there anything that must not go in?", body: "Yes. Classified, export-controlled or otherwise protected government information, and anything about somebody's health." },
];

export const notForYou = [
  "You want one program for bids, payroll, bookkeeping and drawings. This is only the page between the companies.",
  "Nobody on your site has a phone with internet. Web Link needs a connection.",
  "You work alone, without other companies on the job. Then a calendar does it.",
];

// ---- Example one: a late load. The answer comes from the same code that runs a real job. ----
export const lateChoices = [0, 1, 3] as const;
export function lateExample(days: number, today: string): string[] {
  const line = { company: "", mine: false, seen_by: "job" as const, version: 1 };
  const job: LinkJob = {
    job: { id: "j", name: "Example", place: null, starts_on: null, ends_on: null, status: "running", version: 1 }, seat: { id: "s", side: "runner", company_id: "c", lead: true }, companies: [], late: [], asks: [], fixes: [],
    materials: [{ ...line, id: "concrete", bring: false, name: "Concrete", amount: null, needed_by: addDays(today, 5), promised_for: addDays(today, 5 + days), status: "ordered", left_from: null, left_at: null, miles: null, arrives_at: null, arrives_guess: false, spot: null }],
    work: [
      { ...line, id: "pour", company: "Concrete crew", name: "Pour the slab", people: 8, starts_on: addDays(today, 5), ends_on: addDays(today, 5), status: "planned", waits_for: "concrete", after_id: null, due_id: null },
      { ...line, id: "steel", company: "Steel crew", name: "Set the columns", people: 5, starts_on: addDays(today, 7), ends_on: addDays(today, 9), status: "planned", waits_for: null, after_id: "pour", due_id: "check" },
    ],
    deadlines: [{ ...line, id: "check", company: null, name: "Inspection", due_on: addDays(today, 10), done_on: null, after_id: null }],
  };
  const [y, m, d] = today.split("-").map(Number);
  return lateChain(job, new Date(y, m - 1, d, 9)).held("material", "concrete").map(heldWords);
}

// ---- Example two: one job, four companies. sees has to say the same as the wall in the database, which the test compares. ----
export const lookers: { side: LinkSide; label: string }[] = [{ side: "runner", label: "The company running it" }, { side: "partner", label: "Another partner" }, { side: "supplier", label: "The concrete supplier" }, { side: "viewer", label: "The client" }];
export type ExampleLine = { key: string; text: string; note: string; sees: LinkSide[] };
/** Everything below belongs to the concrete crew, a partner on the job. */
export const exampleLines: ExampleLine[] = [
  { key: "material", text: "Concrete, 40 cubic yards, needed on Tuesday", note: "Shared with the job", sees: ["runner", "partner", "supplier"] },
  { key: "work", text: "Pour the slab, 8 people", note: "Shared with the job", sees: ["runner", "partner"] },
  { key: "deadline", text: "Slab finished by Friday", note: "Shared with the job", sees: ["runner", "partner", "viewer"] },
  { key: "runner", text: "Our second crew can only come on Thursday", note: "Shared with the company running the job", sees: ["runner"] },
  { key: "own", text: "What the concrete costs us", note: "A private note", sees: [] },
];
