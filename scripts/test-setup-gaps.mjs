// Offline test: nothing a client types in the setup form gets lost or shows up as "Not provided" on their website (the setup report lines, the reader in the database, the
// planner's and builder's cleaning, and the "your website is waiting for an answer" card).
import { readFileSync } from "node:fs";
import path from "node:path";
import { blockAnswer, lineAnswer, ONLINE_LOCATION_TYPE, serviceAreaAnswer } from "../src/lib/setupReportLines.ts";
import { missingAnswers, MAX_SITE_SERVICES, servicesRead } from "../src/lib/setupWizard.ts";
import { loadMyMissingAnswers, loadStuckClients, missingKeys, missingWords, saveMyMissingAnswers } from "../src/lib/missingBuildAnswers.ts";
import { realAnswer, realLines } from "../supabase/functions/_shared/blank-answers.mjs";

const read = (file) => readFileSync(path.resolve(file), "utf8");
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The database's section reader (migration 103): from the heading to the first empty line.
const section = (report, heading) => { const at = report.indexOf(`${heading}:\n`); if (at < 0) return null; const text = report.slice(at + heading.length + 2); const end = text.indexOf("\n\n"); return (end < 0 ? text : text.slice(0, end)).trim(); };
const typed = "Tree trimming\n\nStump grinding\r\n\r\n  \nBrush clearing\n";
const report = (services) => ["Services / products:", services, "", "Pages / sections needed:", "Home", ""].join("\n");
check("control: the raw text lost everything after the first empty line", section(report(typed.trim()), "Services / products") === "Tree trimming");
check("services typed with empty lines between them all arrive", section(report(blockAnswer(typed)), "Services / products") === "Tree trimming\nStump grinding\nBrush clearing");
check("one city per line stays one line with every city", lineAnswer("Sacramento CA\nRoseville CA,\n\n Folsom  CA") === "Sacramento CA, Roseville CA, Folsom CA" && !/\n/.test(lineAnswer("a\r\nb")));
check("one day per line keeps every day", lineAnswer("Mon-Fri 8am-5pm\nSat 9-12\nSunday closed.") === "Mon-Fri 8am-5pm, Sat 9-12, Sunday closed.");
check("sentences are joined with a space, not a comma", lineAnswer("Call us.\nText is fine.") === "Call us. Text is fine.");
check("empty stays empty", lineAnswer(" \n ") === "" && blockAnswer(undefined) === "" && serviceAreaAnswer("", "Single location") === "");
check("only a national or online business may leave the area empty", serviceAreaAnswer("", ONLINE_LOCATION_TYPE) === "the whole country" && serviceAreaAnswer("Reno", ONLINE_LOCATION_TYPE) === "Reno" && read("src/pages/ClientPortal.tsx").includes(`<option>${ONLINE_LOCATION_TYPE}</option>`));

check("words that mean 'left empty' never count as an answer", ["Not provided", "Not provided / single location", "not provided.", "None", "N/A", "Single location", "Multiple locations", "Service areas / no storefront", "National / online", "", null, 7].every((v) => realAnswer(v) === ""));
check("a real answer is left alone", ["Sacramento", "None of the big chains", "Single location in Reno", "(555) 123-4567"].every((v) => realAnswer(` ${v} `) === v));
check("a longer text only loses the lines that say something was left out", realLines("Home\n\nPreferred contact method: Phone\nAreas not served: Not provided\nNot provided") === "Home\n\nPreferred contact method: Phone" && realLines("We are kind.\nCall us") === "We are kind.\nCall us" && realLines(null) === "");
const plan = read("supabase/functions/prepare-build-plan/index.ts"), build = read("supabase/functions/build-business-website/index.ts");
check("the planner and the builder both clean the area, phone, email and long text", /const serviceArea = realAnswer\(intake\.service_area\) \|\| realAnswer\(clientRes\.data\.service_area\);/.test(plan) && /realLines\(intake\.goals\)/.test(plan) && /contact_phone: realAnswer/.test(plan) && /const serviceArea = realAnswer\(business\.service_area\);/.test(build) && /realLines\(buildPlan\.goals\)/.test(build) && /phone: realAnswer/.test(build) && /email: realAnswer/.test(build));

const portal = read("src/pages/ClientPortal.tsx");
check("both setup reports write one-line answers through the helper, and no report says 'single location' for an empty box", !/Not provided \/ single location/.test(portal) && !/\$\{t\([a-zA-Z]+\) \|\| "Not provided"\}`,\n\s+`(Business|Emergency|Urgent)/.test(portal) && (portal.match(/lineAnswer\(/g) || []).length >= 13);
check("the phone and the area are asked for before sending", same(missingAnswers({ industry: "a", services: "a", brandNotes: "a", locations: "", businessPhone: "", styleDirection: "a", pagesNeeded: "a" }).map((m) => [m.fieldId, m.step]), [["locations", 1], ["business-phone", 2]]));

const eleven = Array.from({ length: 11 }, (_, i) => `S${i + 1}`).join("\n");
check("eleven services: the form says which three do not fit", servicesRead(eleven).shown.length === 8 && same(servicesRead(eleven).left, ["S9", "S10", "S11"]));
check("the form's limit is the builder's limit", build.includes(`filter(Boolean).slice(0, ${MAX_SITE_SERVICES}) : []`) && plan.includes(`services.slice(0, ${MAX_SITE_SERVICES})`) && read("templates/business-v2/app.js").includes(`${MAX_SITE_SERVICES}`));
check("the list is read back, so a comma that splits a service is seen", servicesRead("trees, stumps, and brush").shown.length === 3 && portal.includes("<ServicesRead value={services} />"));

const rpc = (answers) => { const calls = []; return { calls, rpc: async (name, args) => { calls.push([name, args]); return answers[name] ?? { data: null, error: { message: "Could not find the function", code: "PGRST202" } }; } }; };
check("before the migration is applied nothing shows and nothing breaks", same(await loadMyMissingAnswers(rpc({})), []) && same(await loadStuckClients(rpc({})), []));
check("the missing answers are named in plain words, unknown keys are dropped", missingWords(missingKeys(["contact_phone", "x", 3])) === "your business phone" && missingWords(["contact_phone", "service_area"]) === "your business phone and the town or area you work in" && missingWords(["contact_phone"], true) === "business phone");
const saver = rpc({ save_my_missing_build_answers: { data: [], error: null } });
check("saving sends only what was typed", same(await saveMyMissingAnswers(saver, { phone: " 555 123 4567 ", area: " " }), []) && same(saver.calls[0][1], { contact_phone_value: "555 123 4567", service_area_value: null }));
const said = async (message) => saveMyMissingAnswers(rpc({ save_my_missing_build_answers: { data: null, error: { message } } }), { phone: "1", area: "" }).then(() => "", (e) => e.message);
check("only our own sentences reach the client", (await said("Enter a phone number with at least 7 digits.")).includes("7 digits") && !(await said('relation "x" does not exist')).includes("relation"));
check("the owner list keeps the client and the gap", same(await loadStuckClients(rpc({ owner_clients_missing_build_answers: { data: [{ client_id: "c", business_name: "Acme", missing_fields: ["contact_phone"] }, { client_id: "d", missing_fields: [] }], error: null } })), [{ clientId: "c", name: "Acme", missing: ["contact_phone"] }]));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll setup gap checks passed.");
process.exit(failures ? 1 : 0);
