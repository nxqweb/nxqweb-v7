// Offline test for finding F14 (2026-12-04): the shared claim validator (supabase/functions/_shared/ai-grounding.mjs) rejected "fast" but let "fastest" and other superlatives through.
// Proves: the superlative forms are flagged, harmless words are NOT (no new false alarms on normal copy), and a claim the client wrote in their OWN input is still allowed.
import { findUnsupportedMarketingClaims, unsupportedMarketingClaimRules } from "../supabase/functions/_shared/ai-grounding.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const strategyWith = (text) => ({ hero: { headline: text, subheadline: "A simple way to request service." } });
const plain = { business_name: "Acme Co", business_type: "plumbing", service_area: "Chico", services: ["Drain cleaning"], goals: "" };
const flagged = (text, input = plain) => findUnsupportedMarketingClaims(strategyWith(text), input);

const mustFlag = [
  ["The fastest plumbers in town", "speed or responsiveness claim"],
  ["Quickest service around", "speed or responsiveness claim"],
  ["Swiftest response in the county", "speed or responsiveness claim"],
  ["Our finest work, every time", "market leadership claim"],
  ["The greatest roofers", "market leadership claim"],
  ["Number one in the valley", "market leadership claim"],
  ["Number-one choice for homes", "market leadership claim"],
  ["Unbeatable results", "market leadership claim"],
  ["Unmatched care", "market leadership claim"],
  ["Unrivalled and unrivaled service", "market leadership claim"],
  ["Second to none", "market leadership claim"],
  ["Best-in-class repairs", "market leadership claim"],
  ["World-class cleaning", "market leadership claim"],
  ["Top-notch landscaping", "market leadership claim"],
  ["The cheapest estimates", "price claim"],
  ["Lowest prices guaranteed? Lowest price in town", "price claim"],
  ["Lowest rates around", "price claim"],
];
for (const [text, label] of mustFlag) check(`flags: "${text}" (${label})`, flagged(text).includes(label), flagged(text).join(","));

const mustNotFlag = [
  "A simple way to request plumbing service",
  "Reach out quickly with a short message",          // 'quickly' describes the form, it is not a speed promise
  "A faster way to describe your problem",            // comparative about the page, not a boast about the business
  "Easy requests and a clear next step",
  "Find the right service for your property",
  "We help with drain cleaning and water heaters",
  "Leaks, drains, and fixtures explained clearly",
];
for (const text of mustNotFlag) check(`does not flag normal copy: "${text}"`, flagged(text).length === 0, flagged(text).join(","));

check("a claim the client wrote in their OWN input is still allowed (support rule unchanged)", flagged("The fastest plumbers in town", { ...plain, goals: "We want to be the fastest plumbers in town" }).length === 0);
check("the same holds for the price and leadership rules (a client who wrote 'cheapest' or 'finest' themselves may use it)", flagged("The cheapest estimates", { ...plain, goals: "We are the cheapest in the county" }).length === 0 && flagged("Our finest work", { ...plain, goals: "Show our finest work" }).length === 0);
check("the older rules still fire (best, fast, licensed, guarantee)", ["The best plumbers", "Fast service", "Licensed plumbers", "We guarantee it"].every((text) => flagged(text).length > 0));
check("every rule still has a label, a claim pattern and a support pattern", unsupportedMarketingClaimRules.every((rule) => typeof rule[0] === "string" && rule[1] instanceof RegExp && rule[2] instanceof RegExp));
check("rule labels are unique (the owner sees them in error text)", new Set(unsupportedMarketingClaimRules.map((rule) => rule[0])).size === unsupportedMarketingClaimRules.length);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll AI grounding superlative checks passed (offline).");
process.exit(failures ? 1 : 0);
