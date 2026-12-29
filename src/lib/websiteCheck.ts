// The words of the free website check. The facts come from supabase/functions/_shared/website-check.mjs; scripts/test-website-check.mjs fails when a finding has no words here.
import { supabase } from "./supabaseClient";

export type Finding = { key: string; state: "fine" | "fix" | "unsure"; count?: number };
export type WebsiteReport = { address: string; title: string; description: string; findings: Finding[] };
export type CheckAnswer = { report: WebsiteReport; problem: null } | { report: null; problem: string };
type Words = { fine: string; fix: string; why: string; how: string };

const pictures = (n = 0) => (n === 1 ? "1 picture has" : `${n} pictures have`);
const seconds = (ms = 0) => `${(ms / 1000).toFixed(1)} seconds`;

// In the order that matters most to a business: first can people find and use it at all, then the finer points.
const words: Record<string, (count?: number) => Words> = {
  without_www: () => ({ fine: "", fix: "Your site only opens with www in front", why: "Many people leave out the www. They get an error instead of your site.", how: "Ask whoever looks after your domain to send the address without www to the one with it." }),
  findable: () => ({ fine: "Search engines may list it", fix: "Your site tells search engines to stay away", why: "A setting on the page asks at least one search engine not to list it.", how: "Take out the noindex setting, or the line in robots.txt that shuts them out. Leave it if you want to stay hidden." }),
  ai_readers: () => ({ fine: "AI assistants may read it", fix: "Your site tells some AI assistants to stay away", why: "When someone asks an assistant like ChatGPT or Claude about a business like yours, it may not be able to open your site.", how: "This is a choice. If you want to be found there, take the lines that name them out of robots.txt." }),
  phone: () => ({ fine: "Set up for phones", fix: "Not set up for phones", why: "Without this setting a phone shows the whole page tiny, and people have to zoom in to read.", how: "The page needs a viewport setting and a layout that fits small screens." }),
  title: () => ({ fine: "It has a real title", fix: "It has no real title", why: "The title is usually the blue link people see in search results, and the name of the browser tab.", how: "Write what you do and where, like \"Dog grooming in Fresno | Happy Paws\"." }),
  contact: () => ({ fine: "There is a way to reach you", fix: "We found no way to reach you", why: "No phone or email link, no form and no contact page on the front page.", how: "Put a phone number people can tap, or a short form, near the top." }),
  words: (n = 0) => ({ fine: "The words can be read without scripts", fix: n ? `Only ${n} ${n === 1 ? "word" : "words"} can be read without scripts` : "No words can be read without scripts", why: "Some AI assistants and other readers don't run scripts, so they see an almost empty page.", how: "Have the words sent along with the page, or add some if the page is mostly pictures." }),
  fast: (n) => ({ fine: `It answered in ${seconds(n)}`, fix: `It took ${seconds(n)} to answer`, why: "This is the wait before anything can show up. We tried once, from one place, so try it a second time.", how: "Often it's slow hosting, or a page that is put together again for every visitor." }),
  description: () => ({ fine: "It has a description", fix: "It has no description", why: "Search engines may show it under your title. Without one they pick a bit of text themselves.", how: "Write one or two sentences about what you offer and for whom." }),
  safe_parts: (n = 0) => ({ fine: "Everything loads over a safe connection", fix: `${n} ${n === 1 ? "part loads" : "parts load"} over an unsafe connection`, why: "Browsers can block these parts or warn your visitors.", how: "Change their addresses from http:// to https://." }),
  headline: () => ({ fine: "It has a main headline", fix: "It has no main headline", why: "The main headline tells people and search engines in one line what the page is about.", how: "Give the page one big headline (an h1) that says what you do." }),
  pictures: (n) => ({ fine: "Pictures are described in words", fix: `${pictures(n)} no description`, why: "People who can't see a picture hear its description instead. Search engines read it too.", how: "Add a short alt text to each picture. Give one that is only decoration an empty one." }),
  share: () => ({ fine: "It has a picture for sharing", fix: "No picture when someone shares it", why: "A link shared in a message or on social media looks plain without one.", how: "Set a share picture (og:image) for the page." }),
  business_details: () => ({ fine: "Business details are marked up", fix: "Business details are not marked up", why: "A small block of code with your name, area and hours helps search engines understand your business.", how: "Add the details as structured data (schema.org)." }),
  site_map: () => ({ fine: "It has a site map", fix: "We found no site map", why: "A site map lists all your pages, so search engines can find each one. A very small site can do without.", how: "Most website tools can make one. It usually lives at /sitemap.xml." }),
  year: (n) => ({ fine: `The year at the bottom is ${n}`, fix: `The bottom of the page still says ${n}`, why: "An old year makes people wonder if you are still open.", how: "Update it, or let it change by itself each January." }),
  language: () => ({ fine: "It says which language it is in", fix: "It doesn't say which language it is in", why: "Screen readers use this to pick the right voice, and browsers to offer a translation.", how: "Add the language to the page, like lang=\"en\"." }),
};
export const findingKeys = Object.keys(words);

export function wordsFor(finding: Finding): Words | null {
  return Object.hasOwn(words, finding.key) ? words[finding.key](finding.count) : null;
}

const problems: Record<string, string> = {
  bad_address: "That doesn't look like a website address. Try something like example.com.",
  not_found: "We can't find a website at that address. Is it spelled right?",
  not_public: "That address isn't a public website, so we can't check it.",
  not_safe: "We couldn't open that website over a safe connection (https). It may be down right now, or its security certificate is missing or out of date. In that case browsers warn your visitors too, so fix this first.",
  too_slow: "That website took longer than 15 seconds, so we stopped waiting. Your visitors may do the same. Try again in a minute to see if it was a one-time thing.",
  goes_in_circles: "That address keeps sending us somewhere else and never arrives at a page. Browsers may show an error there too.",
  not_let_in: "That website didn't let our checker in. Many sites block robots, so this says nothing bad about it. We just can't read it.",
  asked_us_not_to: "That website asked our checker to stay out, so we did.",
  error_page: "That website answered with an error page instead of its front page.",
  not_a_page: "What we found at that address is a file, not a web page.",
  too_many: "You've used up your checks for now. Try again in an hour, or tomorrow if you've done a lot today.",
  site_busy: "That website has been checked a lot in the last hour. Give it a rest and try again later.",
  busy: "The free check is used up for today. It's back tomorrow.",
  unavailable: "The check isn't working right now. Please try again in a few minutes.",
};
export const problemKeys = Object.keys(problems);
export const problemText = (reason: unknown): string => (typeof reason === "string" && Object.hasOwn(problems, reason) ? problems[reason] : problems.unavailable);

// Only what we know how to show gets through, in our own order.
export function readAnswer(data: unknown): CheckAnswer {
  const body = data && typeof data === "object" ? data as Record<string, unknown> : {};
  if (body.ok !== true || !Array.isArray(body.findings) || typeof body.address !== "string") return { report: null, problem: problemText(body.reason) };
  const findings = (body.findings as Finding[]).filter((item) => item && typeof item.key === "string" && Object.hasOwn(words, item.key) && ["fine", "fix", "unsure"].includes(item.state));
  if (!findings.length) return { report: null, problem: problems.unavailable };
  findings.sort((a, b) => findingKeys.indexOf(a.key) - findingKeys.indexOf(b.key));
  const line = (value: unknown) => (typeof value === "string" ? value : "");
  return { problem: null, report: { address: body.address, title: line(body.title), description: line(body.description), findings } };
}

export async function askForCheck(address: string): Promise<CheckAnswer> {
  if (!supabase) return { report: null, problem: problems.unavailable };
  try {
    const { data, error } = await supabase.functions.invoke("check-any-website", { body: { address } });
    return error ? { report: null, problem: problems.unavailable } : readAnswer(data);
  } catch {
    return { report: null, problem: problems.unavailable };
  }
}
