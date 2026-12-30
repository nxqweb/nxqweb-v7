// Website changes a client asked for that wait for somebody (draft 70). Pure rules and words only.

export type Answer = { question: string; answer: string };
export type WaitingChange = {
  id: string; code: string; businessName: string; type: string; title: string; description: string; status: string; reason: string; question: string; answers: Answer[];
  createdAt: string; clientReady: boolean; siteBuilt: boolean; buildRunning: boolean;
};

const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const words = (value: unknown) => (typeof value === "string" ? value : "");

export function answersFrom(value: unknown): Answer[] {
  return (Array.isArray(value) ? value : []).flatMap((item) => (words(record(item).answer) ? [{ question: words(record(item).question), answer: words(record(item).answer) }] : []));
}

export function waitingChangesFromRows(rows: unknown): WaitingChange[] {
  return (Array.isArray(rows) ? rows : []).flatMap((row) => {
    const value = record(row);
    if (!words(value.id)) return [];
    return [{
      id: words(value.id), code: words(value.request_code), businessName: words(value.business_name) || "A client", type: words(value.request_type).replaceAll("_", " "), title: words(value.title),
      description: words(value.description), status: words(value.status), reason: words(value.reason), question: words(value.question), answers: answersFrom(value.answers), createdAt: words(value.created_at),
      clientReady: value.client_ready === true, siteBuilt: value.site_built === true, buildRunning: value.build_running === true,
    }];
  });
}

// Why a request is on the owner's list, in one line.
export function waitingWhy(item: WaitingChange): string {
  if (item.status === "needs_info") return "Waiting for the client's answer.";
  if (item.status === "failed") return `It did not work. ${item.reason}`.trim();
  if (item.status === "blocked") return item.reason || "It needs a person.";
  return "Nothing picked it up for more than a day.";
}
// Why the website cannot be updated right now; empty when it can.
export function noUpdateReason(item: WaitingChange): string {
  if (!item.clientReady) return "This client is not approved or active, so their website cannot be updated.";
  if (!item.siteBuilt) return "This website has not been built yet.";
  if (item.buildRunning) return "A build is running for this website. You can update it again when that is finished.";
  return "";
}

export const FACTS = [
  { key: "contact_phone", label: "Phone number", list: false }, { key: "contact_email", label: "Email address", list: false }, { key: "service_area", label: "Service area", list: false },
  { key: "about", label: "About the business", list: false }, { key: "add_services", label: "Services to add (one per line)", list: true }, { key: "remove_services", label: "Services to remove (one per line)", list: true },
] as const;
export type FactForm = Partial<Record<(typeof FACTS)[number]["key"], string>>;
// Only what was filled in is sent. The database checks every value again.
export function factsToSend(form: FactForm): Record<string, string | string[]> {
  return Object.fromEntries(FACTS.flatMap(({ key, list }) => {
    const text = (form[key] ?? "").trim();
    if (!text) return [];
    return [[key, list ? [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))].slice(0, 12) : text]];
  }));
}

export type ClientChange = { label: string; tone: "good" | "waiting" | "problem"; detail: string };
// What a client reads about their own request. No internal words.
export function clientChangeState(status: string, plan: unknown): ClientChange {
  const note = words(record(plan).client_note);
  switch (status) {
    case "needs_info": return { label: "We have a question", tone: "problem", detail: "Answer it at the top of this page." };
    case "blocked": return { label: "With our team", tone: "waiting", detail: "A person looks at this and tells you what happens next." };
    case "failed": return { label: "With our team", tone: "waiting", detail: "It did not work the first time. A person looks at it." };
    case "queued": return { label: "Accepted", tone: "waiting", detail: "It will be built soon." };
    case "building": return { label: "Being built", tone: "waiting", detail: "" };
    case "preview_ready": return { label: "Built", tone: "waiting", detail: "It is checked one last time before it goes online." };
    case "published": return { label: "Done", tone: "good", detail: note };
    case "cancelled": return { label: "Not done", tone: "problem", detail: note || "This change was not made." };
    default: return { label: "Received", tone: "waiting", detail: "We are sorting it." };
  }
}
