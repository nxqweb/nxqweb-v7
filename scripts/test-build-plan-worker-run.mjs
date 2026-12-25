// The two website-planning functions, really running against each other (scripts/lib/build-plan-worker-harness.mjs, inside Deno, pretend database, no network), plus the
// tidying of what a client typed (supabase/functions/_shared/plan-input.mjs). Found this way 2026-12-24: without an AI key outside staging the build failed instead of
// going to the owner's AI Desk, and nine services, a service typed twice or a one-word style failed it everywhere.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { cleanServices, clipWords, planTaskInput } from "../supabase/functions/_shared/plan-input.mjs";
import { REVIEWS_LABEL } from "../supabase/functions/_shared/reviews.mjs";
import { SERVICE_DETAILS_LABEL, serviceDetailsReportText } from "../supabase/functions/_shared/service-pages.mjs";
import { TOWN_DETAILS_LABEL, townDetailsReportText } from "../supabase/functions/_shared/town-pages.mjs";
import { validateDeskRequest } from "../src/lib/aiDeskCheck.ts";
import { buildDeskRequest } from "../src/lib/aiDesk.ts";
import { MAX_SITE_SERVICES, servicesRead } from "../src/lib/setupWizard.ts";

import { SAMPLES } from "./fixtures/ai-designer/samples.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 1. The tidying itself
check("a service typed twice counts once, the first spelling stays", same(cleanServices(["Mowing", "mowing", "Edging"]), ["Mowing", "Edging"]));
check("double spaces, links, brackets and single letters are left out", same(cleanServices(["Tree  trimming", "Candles <8oz>", "Menus https://example.com/menu", "x", "", null]), ["Tree trimming", "Candles 8oz", "Menus"]));
check("a whole sentence as a service is cut at a word", (() => { const [name] = cleanServices([`We trim ${"tall trees and ".repeat(12)}`]); return name.length <= 120 && /(tall|trees|and)$/.test(name); })());
check("ordinary services are untouched", same(cleanServices(["Tree trimming", "24-hour plumbing", "Rock & roll lessons"]), ["Tree trimming", "24-hour plumbing", "Rock & roll lessons"]));
check("cutting never leaves half a word or a loose comma", clipWords("one two, three", 9) === "one two" && clipWords("short", 9) === "short");
const longInput = planTaskInput({ services: Array.from({ length: 12 }, (_, i) => `Service ${i + 1}`), goals: "Cheap", desired_style: "Warm", business_name: "B".repeat(400), business_type: "Shop", service_area: "Town, ".repeat(200), approved_pages: ["Home"], product_tier_key: "growth" });
check("the task never gets more than eight services", longInput.services.length === 8 && longInput.services[7] === "Service 8");
check("a one-word answer keeps its word and gets its question", longInput.goals === "What makes the business different: Cheap" && longInput.desired_style === "Style: Warm");
check("a normal answer is not reworded", planTaskInput({ services: ["A1"], goals: "Family owned, since 1990.", desired_style: "Clean, Modern", business_name: "", business_type: "", service_area: "" }).goals === "Family owned, since 1990.");
const named = (name) => planTaskInput({ services: ["A1"], goals: "Family owned.", desired_style: "Clean, Modern", business_name: name, business_type: name, service_area: "" }).business_name;
check("a name that looks like a link or a bracket is respelled for the task, an ordinary one is not", same(["Big Data: Consulting", "Cupcakes <3 Chico", "https://www.example.com", "X", "Joe's \"Best\" BBQ & Grill", "\u82b1\u5e97"].map(named), ["Big Data Consulting", "Cupcakes \u2665 Chico", "example.com", "X business", "Joe's \"Best\" BBQ & Grill", "\u82b1\u5e97"]));
check("a service called \"Data: entry\" keeps its first word", same(cleanServices(["Data: entry", "Menus data:text/html,x"]), ["Data entry", "Menus"]));
check("the form reads the list back the way the planner cleans it", same(servicesRead("Mowing, mowing\nEdging").shown, ["Mowing", "Edging"]) && servicesRead(Array.from({ length: 9 }, (_, i) => `Job ${i}`).join("\n")).left.length === 9 - MAX_SITE_SERVICES);

// 2. The real functions
const nine = Array.from({ length: 9 }, (_, i) => `Service number ${i + 1}`).join("\n");
const oddNames = ["Big Data: Consulting", "Cupcakes <3 Chico", "https://example.com", "X"];
// A client who finished their site with the AI designer (the made-up upholstery workshop).
const { chairs } = SAMPLES;
const designer = { business_name: chairs.facts.name, business_type: chairs.facts.type, service_area: chairs.facts.area, services: chairs.facts.services.join("\n"), goals: chairs.facts.goals };
const finishedWork = (design) => ({ v: 1, step: "done", words: chairs.facts.words, likes: chairs.facts.likes, questions: chairs.questions, answers: chairs.answers, designs: [design], picked: 0 });
const scenarios = [
  { name: "no key", answer: true },
  { name: "no adapter", noAdapter: true, answer: true },
  { name: "ai broken", aiStatus: 500 },
  { name: "ai refuses the key", aiStatus: 401 },
  { name: "staging", environment: "staging" },
  { name: "nine services", environment: "staging", intake: { services: nine } },
  { name: "nine services, no key", answer: true, intake: { services: nine } },
  { name: "service typed twice", environment: "staging", intake: { services: "Mowing, mowing\nEdging  and   trimming" } },
  { name: "one word each", environment: "staging", intake: { goals: "Cheap", desired_style: "Warm" } },
  ...oddNames.map((business_name) => ({ name: business_name, environment: "staging", client: { business_name } })),
  { name: "odd name, no key", answer: true, client: { business_name: oddNames[0] }, intake: { desired_style: "Like https://example.com but green" } },
  { name: "own design", client: designer, intake: designer, design: finishedWork(chairs.designs[0]) },
  { name: "own design, services changed", environment: "staging", client: designer, intake: { ...designer, services: "Chair recovering\nLamp shades" }, design: finishedWork(chairs.designs[0]) },
  { name: "design not finished", environment: "staging", client: designer, intake: designer, design: { ...finishedWork(chairs.designs[0]), step: "picked" } },
  { name: "growth", tier: "growth", corePages: 10, answer: true, client: { notes: `NXQ WEB WEBSITE SETUP REPORT\nServices / products:\nTree trimming\n${REVIEWS_LABEL}:\nNot provided\n${SERVICE_DETAILS_LABEL}:\n${serviceDetailsReportText("Tree trimming = We climb: no trucks on your lawn. | Wood taken away", ["Tree trimming"])}\n${TOWN_DETAILS_LABEL}:\n${townDetailsReportText("Paradise = We cleared nine lots here: all burned oaks. | Same day visits")}\nCompetitors / examples:\nNone` } },
];
const harness = path.resolve("scripts/lib/build-plan-worker-harness.mjs");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "build-plan-run-"));
const map = path.join(dir, "import-map.json");
fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
const run = spawnSync(deno, ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000 });
fs.rmSync(dir, { recursive: true, force: true });
const results = new Map(run.stdout.split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line)).map((item) => [item.name, item]));
check("every scenario ran", results.size === scenarios.length, run.stderr.slice(0, 600));

if (results.size === scenarios.length) {
  const get = (name) => results.get(name);
  const planned = (item) => item.runs.at(-1).completed && item.plan?.ai_enrichment?.status === "validated";
  const noKey = get("no key");
  check("live copy without an AI key: the adapter says so and the task waits in the AI Desk, no retry is used up", noKey.adapterStatuses[0] === 503 && noKey.runs[0].body.ai_desk === "waiting" && noKey.runs[0].deferred && !noKey.runs[0].failed);
  check("live copy without an AI key: the owner's answer then builds the plan", planned(noKey) && noKey.plan.ai_enrichment.ai_source === "owner_ai_desk" && noKey.desk.length === 1 && noKey.desk[0].status === "used", JSON.stringify(noKey.runs.at(-1).body));
  check("the recorded task passes the AI Desk's own checker (a Starter site has three pages)", noKey.desk[0].request.input.approved_pages.length === 3 && same(validateDeskRequest(noKey.desk[0].request), []), validateDeskRequest(noKey.desk[0].request).join(" "));
  check("the recorded task has no contact details", !/555-0100|person@example\.test|Test Person/.test(JSON.stringify(noKey.desk[0].request)));
  check("no adapter at all works as before", get("no adapter").adapterStatuses.length === 0 && planned(get("no adapter")));
  for (const name of ["ai broken", "ai refuses the key"]) check(`a failing AI (${name}) is a failure that is tried again, not an AI Desk task`, get(name).runs[0].failed && !get(name).runs[0].deferred && get(name).desk.length === 0);
  check("staging still plans by itself", planned(get("staging")) && get("staging").desk.length === 0 && get("staging").plan.ai_enrichment.ai_source === "ai_adapter");
  const many = get("nine services");
  check("nine services: the plan is made, eight get words, the ninth stays in the plan", planned(many) && many.plan.services.length === 9 && many.plan.content_strategy.service_descriptions.length === 8, JSON.stringify(many.runs[0].body));
  check("nine services reach the AI Desk as eight", planned(get("nine services, no key")) && get("nine services, no key").desk[0].request.input.services.length === 8 && same(validateDeskRequest(get("nine services, no key").desk[0].request), []));
  check("a service typed twice no longer stops the build", planned(get("service typed twice")) && same(get("service typed twice").plan.services, ["Mowing", "Edging and trimming"]), JSON.stringify(get("service typed twice").runs[0].body));
  check("one-word answers no longer stop the build, and the plan keeps the client's own words", planned(get("one word each")) && get("one word each").plan.goals === "Cheap" && get("one word each").plan.desired_style === "Warm", JSON.stringify(get("one word each").runs[0].body));
  for (const name of oddNames) check(`a business called "${name}" gets its plan, and the plan keeps the real name`, planned(get(name)) && get(name).plan.business.name === name, JSON.stringify([get(name).runs[0].body, get(name).plan?.business]));
  check("an odd name and a link in the style answer also pass the AI Desk", planned(get("odd name, no key")) && same(validateDeskRequest(get("odd name, no key").desk[0].request), []), JSON.stringify(get("odd name, no key").runs.at(-1).body));
  const own = get("own design");
  check("a finished design fills the plan without asking any AI again", planned(own) && own.adapterStatuses.length === 0 && own.desk.length === 0 && own.plan.ai_enrichment.ai_source === "client_design" && own.plan.content_strategy.hero.headline === chairs.designs[0].copy.headline, JSON.stringify(own.runs[0].body));
  check("its background, look, headings and sections are in the plan", own.plan?.site_options.design.scene === "custom" && own.plan.site_options.design.recipe.ground === "weave" && own.plan.site_options.logo_spot === "bar_center" && own.plan.page_copy.homeServicesHeading === "What comes through the door" && own.plan.custom_sections.length === 5 && own.plan.information_architecture.primary_cta === chairs.designs[0].copy.button);
  const changed = get("own design, services changed");
  check("services changed after the design: the look stays, the words are written the usual way", planned(changed) && changed.plan.ai_enrichment.ai_source === "ai_adapter" && changed.plan.site_options.design.scene === "custom" && changed.plan.content_strategy.service_descriptions.length === 2, JSON.stringify(changed.runs[0].body));
  check("a design that is not finished changes nothing, and other plans have no trace of the designer", [get("design not finished"), get("staging")].every((item) => planned(item) && !("custom_sections" in item.plan) && !("scene" in item.plan.site_options.design)));
  check("what the client wrote about a service reaches the plan word for word", same(get("growth").plan?.service_details, [{ service: "Tree trimming", text: "We climb: no trucks on your lawn.\nWood taken away" }]) && same(get("staging").plan?.service_details, []), JSON.stringify(get("growth").plan?.service_details));
  check("and so does what they wrote about a town", same(get("growth").plan?.town_details, [{ town: "Paradise", text: "We cleared nine lots here: all burned oaks.\nSame day visits" }]) && same(get("staging").plan?.town_details, []), JSON.stringify(get("growth").plan?.town_details));
  check("a bigger plan with all four pages works through the AI Desk", planned(get("growth")) && get("growth").desk[0].request.input.approved_pages.length === 4 && same(validateDeskRequest(get("growth").desk[0].request), []));
}

// 3. The copy-by-hand task follows the same rules
const byHand = await buildDeskRequest({ businessName: "Test Shop", fields: [["Industry", "Gifts"], ["Services / products", nine], ["Brand difference / positioning", "Cheap"], ["Style direction", "Warm"]].map(([label, value]) => ({ label, value })) });
check("a task copied by hand passes the checker with nine services and one-word answers", byHand.ok && same(validateDeskRequest(byHand.request), []), JSON.stringify(byHand).slice(0, 300));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll build-plan worker runs passed (pretend database, no network; does not prove a live run).");
process.exit(failures ? 1 : 0);
