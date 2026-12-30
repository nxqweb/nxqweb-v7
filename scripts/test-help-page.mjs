// The Help page (/client/help). Offline. Pinned: every prepared answer has one place on the page, every button or field named in a step is really written on a page that step
// is about (rename a button and this fails until the step says the same), a client only sees help for what they have, and the search finds what people type.
import fs from "node:fs";
import path from "node:path";
import { helpAnswers } from "../supabase/functions/_shared/help-answers.ts";
import { answerQuestion } from "../src/lib/assistantAnswers.ts";
import { chatOnly, helpFor, helpSteps, helpTopics, searchHelp, stepParts, stepText } from "../src/lib/helpGuides.ts";
import { tabsFor } from "../src/lib/portalTabs.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const app = read("src/App.tsx");

// ---- every answer has a place
const every = [{ staff: true, ai: true }, { staff: false, ai: false }].map(helpAnswers);
const placed = [...helpTopics.flatMap((topic) => topic.answers), ...chatOnly];
const ids = [...new Set(every.flat().map((entry) => entry.id))];
check("every prepared answer is in exactly one topic", placed.length === new Set(placed).size && ids.every((id) => placed.includes(id)) && placed.every((id) => ids.includes(id)), [...ids.filter((id) => !placed.includes(id)), ...placed.filter((id) => !ids.includes(id))].join(", "));
const marked = [...new Set(every.flat().filter((entry) => entry.steps).map((entry) => entry.id))].sort().join();
check("the chat says 'Step by step' exactly where the page has steps", marked === Object.keys(helpSteps).sort().join() && answerQuestion("How do I add a product?").steps?.href === "/client/help#add-product" && !answerQuestion("What is SEO?").steps);

// ---- every step tells the truth about the screen
const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const ownWords = /(helpGuides|assistantAnswers|assistantFaq|portalSearch|quickLinks|portalTabs)\.ts$/; // these talk about the buttons, they are not the buttons
function sourceOf(start) {
  const seen = new Set(), wait = [start]; let text = "";
  while (wait.length) {
    const file = wait.pop(); if (seen.has(file) || ownWords.test(file) || !file.startsWith("src/")) continue; seen.add(file); const code = read(file); text += `\n${code}`;
    for (const [, from] of code.matchAll(/(?:from|import)\s*\(?"(\.[^"]+)"/g)) { const base = path.join(path.dirname(file), from); const hit = [base, `${base}.tsx`, `${base}.ts`].find((one) => isFile(one)); if (hit && /\.tsx?$/.test(hit)) wait.push(hit); }
  }
  return text;
}
const known = new Map();
function pageSource(href) {
  if (known.has(href)) return known.get(href);
  if (href === "/client") { known.set(href, sourceOf("src/pages/ClientPortal.tsx")); return known.get(href); }
  const shown = new RegExp(`path === "${href}"\\) return <(\\w+)`).exec(app)?.[1]; let text = "";
  if (shown) { const file = new RegExp(`const ${shown} = named\\(\\(\\) => import\\("\\./([^"]+)"\\)`).exec(app)?.[1]; if (file) text = sourceOf(`src/${file}.tsx`); else text = [...app.matchAll(new RegExp(`import\\("\\./(pages/${shown.replace(/Route$/, "")}[^"]*)"\\)`, "g"))].map((m) => sourceOf(`src/${m[1]}.tsx`)).join("\n"); }
  known.set(href, text); return text;
}
const entries = new Map(every.flat().map((entry) => [entry.id, entry]));
function wrongWords(steps, home) {
  const wrong = [], parts = steps.flatMap(stepParts); const pages = [...new Set([home, ...parts.filter((p) => p.kind === "link").map((p) => p.href)])].filter((href) => href?.startsWith("/client"));
  const text = pages.map(pageSource).join("\n");
  for (const page of pages) if (!pageSource(page)) wrong.push(`no page ${page}`);
  for (const part of parts) if (part.kind === "label" && !text.includes(part.text)) wrong.push(`"${part.text}"`);
  return wrong;
}
const lies = Object.entries(helpSteps).flatMap(([id, steps]) => wrongWords(steps, entries.get(id)?.link?.href).map((word) => `${id}: ${word}`));
check("every button, field and page named in a step really exists there", lies.length === 0, lies.join(" | "));
check("control: a button that is not on the page is caught", wrongWords(["Press **Fly to the moon**."], "/client/files").length === 1 && wrongWords(["Open [X](/client/nope)."], "/client/files").length === 1 && wrongWords(["Press **Connect Stripe**."], "/client/files").length === 1);
check("steps are short, two to five of them, and name something to press or open", Object.values(helpSteps).every((steps) => steps.length >= 2 && steps.length <= 5 && steps.every((step) => stepText(step).length <= 260) && /\*\*/.test(steps.join(" "))), Object.entries(helpSteps).filter(([, steps]) => steps.length < 2 || steps.length > 5 || steps.some((step) => stepText(step).length > 260)).map(([id]) => id).join(", "));
check("nothing half written is left in a step, and no time or result is promised", Object.values(helpSteps).flat().every((step) => !/\*\*|\]\(/.test(stepText(step)) && !/guarantee|business day|within \d+ (hour|day)/i.test(step)));

// ---- only what the client has
const everything = { website: true, store: true, booking: true, members: true, receptionist: true };
const on = { bookingLive: true, membersLive: true, receptionistLive: true, summaryLive: true, team: true, assistant: true, attention: true, google: true, designer: true, formGuard: true };
const nothing = { website: false, store: false, booking: false, members: false, receptionist: false };
const answers = every[1];
const topicsOf = (has) => helpFor(answers, tabsFor(has, on));
const idsOf = (has) => topicsOf(has).flatMap((group) => group.entries.map((entry) => entry.id));
check("somebody with everything sees every answer", idsOf(everything).length === answers.filter((entry) => !chatOnly.includes(entry.id)).length);
const store = idsOf({ ...nothing, store: true }), website = idsOf({ ...nothing, website: true }), booking = idsOf({ ...nothing, booking: true });
check("a store client sees nothing about a website or bookings they do not have", store.includes("add-product") && store.includes("reviews") && !["change", "domain", "seo", "hours", "leads"].some((id) => store.includes(id)));
check("a website client sees no store help, a booking client no website help", website.includes("domain") && !["add-product", "orders", "hours"].some((id) => website.includes(id)) && booking.includes("hours") && !["domain", "payment"].some((id) => booking.includes(id)));
check("everybody can find cancelling, their data and a person", [store, website, booking, idsOf(nothing)].every((list) => ["cancel", "privacy", "data-copy", "person", "login"].every((id) => list.includes(id))));

// ---- search
const groups = topicsOf(everything), first = (typed) => searchHelp(groups, typed)[0]?.id;
const wants = { "sold out": "stock", "refund": "card-refund", "add product": "add-product", "how do i get paid": "payment", "venmo": "payment", "domain": "domain", "holiday": "hours", "excel": "import-products", "shipping": "shipping", "qr code": "store-link", "2fa": "two-step", "logo": "files", "packing slip": "orders", "categories": "categories", "cancel my plan": "cancel" };
const missed = Object.entries(wants).filter(([typed, id]) => !searchHelp(groups, typed).slice(0, 3).some((entry) => entry.id === id)).map(([typed]) => `${typed} -> ${first(typed)}`);
check("what people type is in the first three answers", missed.length === 0, missed.join(" | "));
check("a word nobody wrote finds nothing, and one letter finds nothing", searchHelp(groups, "zebra crossing").length === 0 && searchHelp(groups, "a").length === 0 && searchHelp(groups, " ").length === 0);
check("the search stays inside what the client has", searchHelp(topicsOf({ ...nothing, website: true }), "add product").every((entry) => entry.id !== "add-product"));

// ---- wiring
const page = read("src/pages/ClientHelp.tsx"), help = read("src/components/ReportProblem.tsx");
check("the page is wired, and the Help window leads to it", /path === "\/client\/help"\) return <ClientHelp \/>/.test(app) && /href="\/client\/help"/.test(help) && read("src/lib/portalTabs.ts").includes('"/client/help"') && read("src/lib/quickLinks.ts").includes('"/client/help"'));
check("'Message a person' opens the window everybody knows, and opening it sends nothing", /openHelpWindow\(\{ person: true/.test(page) && /onHelpWish\(/.test(help) && !/rpc\(|insert\(|update\(/.test(page) && !/rpc\(|fetch\(/.test(read("src/lib/helpWindow.ts")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nThe Help page checks passed (offline).");
process.exit(failures ? 1 : 0);
