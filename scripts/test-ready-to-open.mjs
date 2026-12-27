// Offline test: the owner's "Ready to open" list says "done" only for what it was shown, and the secret names, events and links in it are the ones the code really uses.
import fs from "node:fs";
let failures = 0;
const check = (name, ok) => { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}`); } };
const { openItems, openHeadline, planPaymentEvents, aiSecretNames } = await import("../src/lib/readyToOpen.ts");
const nothing = { host: "some-test.netlify.app", functionsUrl: "", links: null, stripeHeard: null, checks: null, backup: "waiting", twoStep: null, legalApproved: false, ticks: [] };
const by = (facts) => Object.fromEntries(openItems({ ...nothing, ...facts }).map((item) => [item.key, item]));
const link = (test) => `https://buy.stripe.com/${test ? "test_" : ""}abcdef123456`;
const three = (test) => ({ starter_url: link(test), growth_url: link(test), intelligence_url: link(test) });

check("with nothing readable nothing counts as done", openItems(nothing).every((item) => item.state !== "done") && openHeadline(openItems(nothing)).next.key === "address");
check("a test address, this computer and an empty name are not an own web address; a real one is", ["x.netlify.app", "netlify.app", "localhost", "127.0.0.1", ""].every((host) => by({ host }).address.state === "missing") && by({ host: "example.com" }).address.state === "done");
check("Stripe never turns done by itself: the page cannot tell a real payment from a test", by({ links: three(false), stripeHeard: true }).stripe.state === "started" && by({ links: three(true) }).stripe.state === "started" && by({ stripeHeard: true }).stripe.state === "started" && by({ links: { starter_url: "https://evil.example/x" }, stripeHeard: false }).stripe.state === "missing");
check("the words count real and test links apart", /1 of 3 plans have a real payment link, 1 has a test link\./.test(by({ links: { starter_url: link(false), growth_url: link(true) } }).stripe.now));
const ai = (status, configured) => ({ checks: [{ check_key: "business_build_plan_ai_ready", required: false, status, evidence: { adapter_metadata: { provider_configured: configured } } }] });
check("an AI key that wrote no plan yet is only started", by(ai("unknown", false)).ai.state === "missing" && by(ai("unknown", true)).ai.state === "started" && by(ai("ready", true)).ai.state === "done");
check("email never turns done by itself: the page cannot see the sender", by({ checks: [{ check_key: "notification_pipeline_ready", required: false, status: "ready" }] }).email.state === "started");
check("protection needs both the second login step and a working backup", by({ twoStep: true }).protection.state === "started" && by({ twoStep: true, backup: "good" }).protection.state === "done" && by({ twoStep: false, backup: "bad" }).protection.state === "missing");
const checks = (last) => [{ check_key: "a", required: true, status: "ready" }, { check_key: "b", required: true, status: last }, { check_key: "c", required: false, status: "unknown" }];
check("the last checks count only what is required", by({ checks: checks("unknown") }).checks.state === "started" && by({ checks: checks("ready") }).checks.state === "done" && by({ checks: [] }).checks.state === "missing");
const ticks = ["hosting", "live-copy", "business", "email", "stripe", "ai", "legal", "nonsense"];
check("a tick counts only where the page cannot see it", by({ ticks }).hosting.state === "done" && by({ ticks }).email.state === "done" && by({ ticks }).stripe.state === "done" && by({ ticks }).ai.state === "missing" && by({ ticks }).legal.state === "missing");
const all = openItems({ ...nothing, host: "example.com", links: three(false), stripeHeard: true, checks: [...ai("ready", true).checks, { check_key: "x", required: true, status: "ready" }], backup: "good", twoStep: true, legalApproved: true, ticks });
check("when all is done it says so", openHeadline(all).left === 0 && openHeadline(all).next === null && /You can open/.test(openHeadline(all).text));

check("the receptionist is an extra: it never stands in the way of opening, and says what it needs", (() => { const item = all.find((one) => one.key === "receptionist"); return item.later === true && item.state === "unknown" && item.steps.length >= 8 && by({ ticks: ["receptionist"] }).receptionist.state === "done"; })());
const read = (file) => fs.readFileSync(file, "utf8");
const functions = ["supabase/functions", "docs/drafts/functions/receptionist-call-webhook"].flatMap((dir) => fs.readdirSync(dir, { recursive: true }).filter((file) => /\.(ts|mjs)$/.test(file)).map((file) => read(`${dir}/${file}`))).join("\n");
const names = openItems(nothing).flatMap((item) => item.steps.flatMap((step) => step.names ?? []));
check("every secret named on the page is one a function reads", names.filter((name) => /^[A-Z_]+$/.test(name)).length >= 8 && names.filter((name) => /^[A-Z_]+$/.test(name)).every((name) => functions.includes(`"${name}"`)) && aiSecretNames.length === 1);
const webhook = read("supabase/functions/ingest-stripe-webhook/index.ts");
const { checkoutEvents } = await import("../supabase/functions/_shared/plan-checkout.ts");
const handled = [...new Set([...webhook.match(/eventType===?=?"[a-z_.]+"/g).map((found) => found.split('"')[1]), ...checkoutEvents])].sort();
check("the Stripe events named are exactly the ones the webhook acts on", JSON.stringify(handled) === JSON.stringify([...planPaymentEvents].sort()));
const app = read("src/App.tsx");
check("links inside the site go to real pages, outside links are https", openItems(nothing).flatMap((item) => item.steps).filter((step) => step.href).every((step) => (step.href.startsWith("/") ? app.includes(`path === "${step.href}"`) : step.href.startsWith("https://"))));
check("the page is for the owner only and is in the owner's list", /"\/owner\/ready-to-open"\) return <OwnerProtectedRoute>/.test(app) && read("src/lib/ownerLinks.ts").includes('"/owner/ready-to-open"'));
check("the webhook address is the real one when the page knows it", by({ functionsUrl: "https://abc.supabase.co/functions/v1" }).stripe.steps.some((step) => step.text.includes("https://abc.supabase.co/functions/v1/ingest-stripe-webhook")));
if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");
