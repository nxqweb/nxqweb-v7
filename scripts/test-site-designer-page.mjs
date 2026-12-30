// "Design my website" in the client portal, offline: it is off, a drawing is only ever shown as pictures, asking and waiting always ends, and the "not part of your plan" window promises nothing
// that is not true. The walk in a real browser is scripts/manual/site-designer-e2e.mjs.
import fs from "node:fs";
import { drivingFacts, drivingIdeas, PIXEL } from "./lib/drawn-sample.mjs";
import { designStep } from "../supabase/functions/_shared/ai-designer-steps.mjs";
import { askForIdeas, createSiteDesigner, designerWords, isPaidReason, LOOKS, PAID_REASONS, readDesignerAnswer, watchDrawing } from "../src/lib/siteDesigner.ts";
import { siteDesignerOn } from "../src/lib/siteDesignerConfig.ts";
import { limitRequest, limitWords, NO_LIMIT_FACTS, readLimitFacts } from "../src/lib/planLimit.ts";
import { checkAllowances, keptPercent, readAllowances } from "../src/lib/aiAllowances.ts";
import { portalTabs, tabsFor, hasUntilKnown } from "../src/lib/portalTabs.ts";

let failures = 0;
const check = (name, ok, extra = "") => { if (!ok) failures += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${typeof extra === "string" ? extra : JSON.stringify(extra).slice(0, 600)}`}`); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => fs.readFileSync(file, "utf8");

// ---- off
const page = read("src/pages/ClientWebsiteDesigner.tsx"); const route = read("src/pages/ClientWebsiteDesignerRoute.tsx");
check("switched off: no menu entry, no question to the server", siteDesignerOn === false && /siteDesignerOn && supabase \? createSiteDesigner/.test(route) && /if \(!siteDesignerOn\) return;/.test(route) && portalTabs.some((t) => t.pages.some((p) => p.href === "/client/design" && p.needs === "designer")) && !tabsFor(hasUntilKnown, {}).some((t) => t.pages.some((p) => p.href === "/client/design")));
check("the portal's menu asks for the switch without loading the designer", read("src/lib/portalHas.ts").includes('from "./siteDesignerConfig"') && !/^import/m.test(read("src/lib/siteDesignerConfig.ts")));
check("what the AI is told never lands in the portal's files", !/(ai-designer(-steps)?|site-ideas|drawing-[a-z]+|drawn-[a-z]+)\.mjs/.test(read("src/lib/siteDesigner.ts").replace(/^\/\/.*$/gm, "")) && !/^import .*ai-designer/m.test(read("supabase/functions/_shared/design-parts.mjs")));

// ---- reading what the server says
check("nonsense from the server is a calm sentence, never a crash", [null, 5, "x", [], {}, { ok: true, step: "root" }, { ok: true, step: "choose", ideas: [{ name: 1 }, null], questions: "x", working: 7, offer: 7, picked: "0" }].every((raw) => { const a = readDesignerAnswer(raw); return a.view === null || (a.view.ideas.every((i) => i.name === "") && !a.view.offer && a.view.picked === -1 && a.view.questions.length === 0); }) && readDesignerAnswer(null).reason === "unavailable");
const show = read("src/components/DesignShow.tsx");
check("a drawing is shown as pictures only: nothing but a JPEG gets through, and the page has no place where its code could run", same(readDesignerAnswer({ ok: true, step: "drawn", pictures: { wide: [PIXEL, "<svg onload=x>", 5, 'x" onerror="y'], phone: "x" } }).pictures, { wide: [PIXEL], phone: [] }) && !/iframe|dangerouslySetInnerHTML|innerHTML/.test(show + page));
const refused = createSiteDesigner({ invoke: async () => ({ data: null, error: { context: { json: async () => ({ ok: false, reason: "off" }) } } }) }); const lost = createSiteDesigner({ invoke: async () => { throw new Error("offline"); } });
check("a turned down or lost request says why", (await refused({ action: "state" })).reason === "off" && (await lost({ action: "state" })).reason === "unavailable");
const steps = read("supabase/functions/_shared/ai-designer-steps.mjs"); const fn = read("docs/drafts/functions/design-client-site/index.ts");
const reasons = [...new Set([...steps.matchAll(/no\("([a-z_]+)"\)/g), ...fn.matchAll(/reason: "([a-z_]+)"/g)].map((m) => m[1]))].filter((r) => !["post_only", "request_invalid", "unavailable"].includes(r));
check("every reason the server can give has words of its own, or opens the plan window", reasons.length > 12 && reasons.every((r) => isPaidReason(r) || designerWords(r) !== designerWords("something new")), reasons.filter((r) => !isPaidReason(r) && designerWords(r) === designerWords("something new")).join());

// ---- it always ends
const watch = async (answer, wanted = () => true) => { let calls = 0; const told = []; await watchDrawing(async () => { calls += 1; return answer(calls); }, (a) => told.push(a), wanted, async () => undefined); return { calls, told }; };
const going = { ok: true, reason: "", again: false, view: { step: "drawing", working: { kind: "first", minutes: 1, stage: "drawing" } }, pictures: null }; const ready = { ...going, view: { step: "drawn", working: null } };
check("a drawing that never ends is looked at a fixed number of times", (await watch(() => going)).calls === LOOKS);
check("it stops looking when the drawing is there, at a no, and when the page is closed", (await watch((n) => (n < 4 ? going : ready))).calls === 4 && (await watch(() => ({ ...going, ok: false, reason: "no_design" }))).calls === 1 && await (async () => { let open = 3; return (await watch(() => going, () => (open -= 1) > 0)).calls < 3; })());
const shaky = await watch((n) => (n < 4 ? { ok: false, reason: "unavailable", view: null } : ready)); check("a few lost answers are nothing to worry anybody about, a line that stays dead is said once", shaky.calls === 4 && shaky.told.length === 1 && await (async () => { const dead = await watch(() => ({ ok: false, reason: "unavailable", view: null })); return dead.calls === 6 && dead.told.length === 1; })());
let asked = 0; await askForIdeas(async () => { asked += 1; return { ...going, again: true }; }); check("ideas that were sent back are asked for once more, not for ever", asked === 2);

// ---- the way to the drawing with the real step rules
let work = null; let calls = 0; const script = [{ questions: [{ question: "What do people say after the first lesson?", hint: "One sentence." }] }, drivingIdeas]; const { words, ...known } = drivingFacts;
const real = createSiteDesigner({ invoke: async (_n, { body }) => ({ data: await designStep(body, { business: known, work, save: async (next) => { work = JSON.parse(JSON.stringify(next)); }, ask: async () => ({ state: "answered", output: script[calls++] }), others: async () => [] }), error: null }) });
await real({ action: "describe", words, likes: "" }); await real({ action: "answer", answers: ["Less scary than I thought."] }); const latest = (await askForIdeas(real)).view;
check("describe, answer, three ideas: ready to pick after two short AI calls", latest?.step === "choose" && latest.ideas.length === 3 && latest.ideas.every((i) => i.name && i.see && i.scroll && i.look && i.why) && latest.moreIdeas && calls === 2 && latest.business.name === known.name);

// ---- the plan window
const kinds = ["month", "feature", "design_changes", "design_done"]; const facts = { startsAgain: "January 9", priceCents: 500 };
check("it says that nothing is charged without a yes, and always has a way out", kinds.every((k) => [NO_LIMIT_FACTS, facts].every((f) => { const w = limitWords(k, f); return w.lines.some((l) => l.startsWith("Nothing is charged until you say yes")) && w.later && w.ask && /not (covered|part)/.test(w.title); })));
check("a price is only named when the owner has set one", !/\$/.test(JSON.stringify(kinds.map((k) => limitWords(k, NO_LIMIT_FACTS)))) && limitWords("month", facts).lines.join(" ").includes("$5 once"));
check("the day comes from the server, and a server that cannot answer leaves it out", (await readLimitFacts({ rpc: async () => ({ data: { starts_again: "2027-01-09T00:00:00Z", pack_price_cents: 0 }, error: null }) })).startsAgain === "January 9" && same(await readLimitFacts({ rpc: async () => { throw new Error("x"); } }), NO_LIMIT_FACTS) && same(await readLimitFacts(null), NO_LIMIT_FACTS));
check("the request to the team names what is wanted and agrees to nothing", /^\[Extra AI request\] More design changes\nFor: Designing my website\n\nbigger prices\n\nPlease tell me the price first\. I have not agreed/.test(limitRequest("design_changes", "Designing my website", " bigger prices ")) && limitRequest("month", "x", "y".repeat(9000)).length < 800);
check("all four plan reasons lead to that window", PAID_REASONS.every((r) => page.includes(`${r}: "`)));

// ---- the owner's amounts (made-up numbers here; the real ones are only in the database)
const saved = { pack_price_cents: 1000, pack_usable_cents: 200, plans: [{ tier: "a", name: "A", price: 40, first_month_cents: 300, monthly_cents: 250 }, { tier: "b", name: "B", price: null, first_month_cents: null, monthly_cents: null }] };
const form = readAllowances(saved); const typed = (patch, pack = form.packCost) => checkAllowances({ ...form, packCost: pack, plans: [{ ...form.plans[0], ...patch }, form.plans[1]] });
check("the owner's amounts go in and out unchanged, an empty plan stays empty", same(checkAllowances(form), { ok: true, plans: saved.plans.map((p) => ({ tier: p.tier, first_month_cents: p.first_month_cents, monthly_cents: p.monthly_cents })), packUsableCents: 200 }) && keptPercent(40, form.plans[0].month) === 93);
check("typing mistakes and amounts past the 30 percent line are stopped before the database sees them", [{ first: "abc" }, { first: "" }, { first: "2" }, { first: "12.01" }, { month: "-1" }].every((p) => !typed(p).ok) && typed({ first: "12" }).ok && !typed({}, "3.01").ok && !typed({}, "").ok && [null, {}, { plans: [] }, "x"].every((v) => readAllowances(v) === null));

console.log(failures ? `\n${failures} failed.` : "\nAll website designer page checks passed.");
process.exit(failures ? 1 : 0);
