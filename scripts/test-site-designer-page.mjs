// "Design my website" in the client portal (2026-12-25), offline: it is off, the preview is the website the builder would make, asking for designs always ends, and the "not part of your plan" window promises nothing
// that is not true. The walk in a real browser is scripts/manual/site-designer-e2e.mjs.
import fs from "node:fs";
import { SAMPLES } from "./fixtures/ai-designer/samples.mjs";
import { sampleSite } from "./lib/sample-site.mjs";
import { normalizeDesign, normalizeFacts } from "../supabase/functions/_shared/ai-designer.mjs";
import { designStep, publicView, readWork } from "../supabase/functions/_shared/ai-designer-steps.mjs";
import { askForChange, createSiteDesigner, designerLimits, designerWords, designPreview, isPaidReason, makeDesigns, PAID_REASONS, readDesignerAnswer } from "../src/lib/siteDesigner.ts";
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
check("what the AI is told never lands in the portal's files", !/ai-designer(-steps)?\.mjs/.test(read("src/lib/siteDesigner.ts").replace(/^\/\/.*$/gm, "")) && !/^import .*ai-designer/m.test(read("supabase/functions/_shared/design-parts.mjs")));

// ---- the preview is the site the builder makes
for (const [name, sample] of Object.entries(SAMPLES)) for (const [i, raw] of sample.designs.entries()) {
  const facts = normalizeFacts({ ...sample.facts, answers: sample.questions.map((q, n) => ({ question: q.question, answer: sample.answers[n] })) }); const design = normalizeDesign(raw, facts);
  const site = JSON.parse(sampleSite(design, facts).files["site.config.js"].slice("export const siteConfig = ".length).replace(/;\s*$/, ""));
  const mine = designPreview(design, { name: facts.name, type: facts.type, area: facts.area, pages: facts.pages });
  const { scene, recipe, opening, services, fonts, corners } = mine.design.mix;
  check(`${name} ${i + 1}: same words, look and background as the finished site`, same([mine.brand.headline, mine.brand.primaryCta, mine.services, mine.trust, mine.about], [site.brand.headline, site.brand.primaryCta, site.services, site.trust, site.about]) && same(mine.pageCopy, site.pageCopy) && same([scene, recipe, opening, services, fonts, corners], [site.design.scene, site.design.recipe, site.design.opening, site.design.services, site.design.fonts, site.design.corners]) && mine.design.colorMode === site.design.colorMode, [mine.about, site.about]);
}
const small = designPreview({ ...SAMPLES.driving.designs[0], sections: [{ kind: "words", look: "big", tone: "calm", page: "about", after: "opening", text: "x" }] }, { name: "A", type: "B", area: "", pages: ["home", "services", "contact"] });
check("a plan without an About page shows what was made for it on the home page", small.sections[0].page === "home" && small.sections[0].after === "about");

// ---- reading what the server says
check("nonsense from the server is a calm sentence, never a crash", [null, 5, "x", [], {}, { ok: true, step: "root" }, { ok: true, step: "pick", designs: [{ look: 1 }, null], offer: 7, questions: "x" }].every((raw) => { const a = readDesignerAnswer(raw); return a.view === null || (a.view.designs.every((d) => d === null) && a.view.offer === null); }) && readDesignerAnswer(null).reason === "unavailable");
const refused = createSiteDesigner({ invoke: async () => ({ data: null, error: { context: { json: async () => ({ ok: false, reason: "off" }) } } }) }); const lost = createSiteDesigner({ invoke: async () => { throw new Error("offline"); } });
check("a turned down or lost request says why", (await refused({ action: "state" })).reason === "off" && (await lost({ action: "state" })).reason === "unavailable");
const steps = read("supabase/functions/_shared/ai-designer-steps.mjs"); const fn = read("docs/drafts/functions/design-client-site/index.ts");
const reasons = [...new Set([...steps.matchAll(/no\("([a-z_]+)"\)/g), ...fn.matchAll(/reason: "([a-z_]+)"/g)].map((m) => m[1]))].filter((r) => !["post_only", "request_invalid", "unavailable"].includes(r));
check("every reason the server can give has words of its own, or opens the plan window", reasons.length > 12 && reasons.every((r) => isPaidReason(r) || designerWords(r) !== designerWords("something new")), reasons.filter((r) => !isPaidReason(r) && designerWords(r) === designerWords("something new")).join());

// ---- it always ends
const count = async (answer) => { let calls = 0; const seen = []; await makeDesigns(async (ask) => { calls += 1; seen.push(ask.action); return answer(calls); }, () => undefined, () => true, async () => undefined); return { calls, seen }; };
const going = { ok: true, reason: "", again: true, view: { step: "designing" } };
check("a server that always wants more is asked a fixed number of times", (await count(() => going)).calls === designerLimits.designs * designerLimits.tries + 1);
const waited = await count(() => ({ ...going, ok: false, reason: "busy" })); check("a busy server is only looked at, a fixed number of times, never asked for a second design", waited.seen.filter((a) => a === "design").length === 1 && waited.calls === 13, waited);
check("it stops at the first no, and when the page is closed", (await count(() => ({ ok: false, reason: "allowance_used", again: false, view: null }))).calls === 1 && await (async () => { let calls = 0; await makeDesigns(async () => { calls += 1; return going; }, () => undefined, () => calls < 2); return calls; })() === 2);
let changes = 0; await askForChange(async () => { changes += 1; return going; }, "warmer"); check("a change that was sent back is asked for once more, not for ever", changes === 2);

// ---- the whole way with the real step rules
const { oysters } = SAMPLES; let work = null; let calls = 0; const script = [{ questions: oysters.questions }, ...oysters.designs]; const { words, likes, ...known } = oysters.facts;
const real = createSiteDesigner({ invoke: async (_n, { body }) => ({ data: await designStep(body, { business: known, work, save: async (next) => { work = JSON.parse(JSON.stringify(next)); }, ask: async () => ({ state: "answered", output: script[calls++] }), others: async () => [] }), error: null }) });
await real({ action: "describe", words, likes }); await real({ action: "answer", answers: oysters.answers }); let latest = null; await makeDesigns(real, (a) => { latest = a.view; }, () => true);
check("describe, answer, three designs: ready to pick after four AI calls", latest?.step === "pick" && latest.designs.every(Boolean) && latest.designs.length === 3 && calls === 4);
check("the page gets the pages of the plan", same(readDesignerAnswer({ ok: true, ...publicView(readWork(work), { ...known, pages: ["home", "contact"] }) }).view.business.pages, ["home", "contact"]));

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
