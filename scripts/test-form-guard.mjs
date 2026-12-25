// Bot protection on the public forms (booking, store orders, store requests, contact form, sign-in screens). Offline: runs the real rules with pretend
// outside calls, and checks the wiring in the pages. Two promises are pinned: a broken check never blocks a customer, and nothing is switched on early.
import fs from "node:fs";
import { checkPublicForm } from "../docs/drafts/functions/check-public-form/core.ts";
import { connectionLimitPattern, notConfirmedMessage, notConfirmedPattern, readGuardAnswer, tooManyMessage } from "../src/lib/formGuardRules.ts";
import { friendlyBookingError } from "../src/lib/bookingForm.ts";
import { edgeFunctionManifest } from "./edge-function-manifest.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const read = (file) => fs.readFileSync(file, "utf8");
const pass = "a".repeat(64);

// ---- the server's rules
async function ask(payload, { verify = null, result = { allowed: true, pass } } = {}) {
  const seen = [];
  const answer = await checkPublicForm(payload, "203.0.113.5", { verifyToken: verify, check: async (input) => { seen.push(input); return result; } });
  return { answer, seen };
}
const form = { kind: "booking", slug: " My-Shop ", trap: "", challenge_token: "t" };
{
  const { answer, seen } = await ask(form);
  check("a normal visitor gets a yes and a one-use pass", answer.status === 200 && same(answer.body, { allowed: true, pass }));
  check("the database is told the form, the page and the address, and nothing else", same(seen, [{ kind: "booking", slug: "my-shop", address: "203.0.113.5", verdict: "ok" }]), JSON.stringify(seen));
}
for (const [name, payload] of [["an unknown form", { ...form, kind: "contact" }], ["no page", { ...form, slug: "  " }], ["a list", [form]], ["nothing", null]]) {
  const { answer, seen } = await ask(payload);
  check(`${name} is refused without touching the database`, answer.status === 400 && answer.body.allowed === false && seen.length === 0);
}
{
  let asked = 0;
  const { answer, seen } = await ask({ ...form, trap: "http://spam" }, { verify: async () => { asked += 1; return true; }, result: { allowed: false, reason: "trap" } });
  check("a filled hidden box is written down as a bot, without spending a bot check", seen[0].verdict === "trap" && asked === 0);
  check("the bot is not told what gave it away", same(answer.body, { allowed: false, reason: "not_confirmed" }), JSON.stringify(answer.body));
}
const verdictWith = async (payload, verify) => (await ask(payload, { verify })).seen[0].verdict;
check("with a key: a missing or oversized token fails the check", await verdictWith({ ...form, challenge_token: "" }, async () => true) === "failed_check" && await verdictWith({ ...form, challenge_token: "x".repeat(2049) }, async () => true) === "failed_check");
check("with a key: a clear no fails, a yes passes", await verdictWith(form, async () => false) === "failed_check" && await verdictWith(form, async () => true) === "ok");
check("with a key: the bot-check service being down does not close the shop", await verdictWith(form, async () => { throw new Error("down"); }) === "ok");
check("without a key: a missing token is fine", await verdictWith({ ...form, challenge_token: "" }, null) === "ok");
check("a visitor over the limit is told so", same((await ask(form, { result: { allowed: false, reason: "too_many" } })).answer.body, { allowed: false, reason: "too_many" }));
check("an answer the database never gave is a no", (await ask(form, { result: {} })).answer.body.allowed === false);

// ---- what the page does with the answer
check("page: a clear no stops the form, in plain words", same(readGuardAnswer({ allowed: false, reason: "too_many" }), { allowed: false, message: tooManyMessage }) && same(readGuardAnswer({ allowed: false, reason: "not_confirmed" }), { allowed: false, message: notConfirmedMessage }));
check("page: no answer, a broken answer or an unknown reason lets the form through", [null, undefined, "", 5, [], {}, { allowed: "no" }, { allowed: false, error: "Unknown form." }].every((data) => same(readGuardAnswer(data), { allowed: true, pass: null })));
check("page: only a well-formed pass is sent along", readGuardAnswer({ allowed: true, pass }).pass === pass && [`${pass}\r\nx: y`, pass.toUpperCase(), "", 7].every((bad) => readGuardAnswer({ allowed: true, pass: bad }).pass === null));

// ---- the database's own refusals reach the visitor in the same words
const draft = read("supabase/migrations/323_public_form_visitor_limits.sql");
const refusals = [...draft.matchAll(/raise exception '([^']+(?:''[^']*)*)'/g)].map((m) => m[1].replaceAll("''", "'"));
const limitRefusals = refusals.filter((text) => /from your connection/.test(text));
check("migration 323: every limit message is recognised by the page", limitRefusals.length === 2 && limitRefusals.every((text) => connectionLimitPattern.test(text) && friendlyBookingError(text) === tooManyMessage), JSON.stringify(refusals));
check("migration 323: the no-pass message is recognised by the page", refusals.some((text) => notConfirmedPattern.test(text) && friendlyBookingError(text) === notConfirmedMessage));
check("migration 323: passes are not required until the owner turns that on", /require_form_pass boolean not null default false/.test(draft));

// ---- wiring
const guard = read("src/lib/formGuard.ts");
check("the check is off until its function is live, and off means the form goes out unchanged", /export const formGuardOn = false;/.test(guard) && /if \(!formGuardOn \|\| !supabase\) return \{ allowed: true, pass: null \};/.test(guard) && /return pass \? call\.setHeader\("x-nxq-form-pass", pass\) : call;/.test(guard));
const functions = JSON.stringify(edgeFunctionManifest);
check("check-public-form is still only a draft (flip this when it is adopted)", !fs.existsSync("supabase/functions/check-public-form") && !functions.includes("check-public-form"));
const booking = read("src/lib/bookingSupabaseGateway.ts");
check("booking: both ways of sending ask first and carry the pass", /checkPublicForm\("booking", input\.slug, input\.website \|\| ""\)/.test(booking) && ["submit_public_booking_request_for_person", "submit_public_booking_request"].every((rpc) => booking.includes(`withFormPass(client.rpc("${rpc}"`)));
const sends = fs.readdirSync("src", { recursive: true }).filter((file) => /\.tsx?$/.test(file)).flatMap((file) => read(`src/${file}`).split("\n").filter((line) => /\.rpc\(.*"(submit_public|create_public)_/.test(line)).map((line) => [file, line]));
const forgot = sends.filter(([, line]) => !/withFormPass\(\w+\.rpc\(/.test(line));
check("every public form in the app carries the pass (booking 2, orders 2, requests 1)", sends.length === 5 && forgot.length === 0, `${sends.length} found; without a pass: ${forgot.map(([file]) => file).join(",")}`);
for (const [name, kind] of [["PublicCommerceStorefront", "order"], ["PublicCommerceCheckout", "order"], ["PublicCommerceRequest", "request"]]) {
  const text = read(`src/pages/${name}.tsx`);
  check(`${name}: it asks the check first and stops on a no`, text.includes(`await checkPublicForm("${kind}"`) && /if \(!guard\.allowed\) \{[^}]*setError\(guard\.message\);[^}]*return; \}/.test(text) && text.indexOf("checkPublicForm(\"") < text.indexOf("withFormPass(supabase"));
}
check("sign-in, signup and password reset send the bot-check token once there is a key", ["PortalLogin", "PortalSignup", "ForgotPassword", "PublicShopperAccount"].every((name) => /await authBotCheck\(\)/.test(read(`src/pages/${name}.tsx`)))
  && /await passwordIsRight\(/.test(read("src/pages/ClientSettings.tsx")) && /await authBotCheck\(\)/.test(read("src/lib/twoStep.ts")));
const bot = read("src/lib/botCheck.ts");
check("the bot check sleeps without its public key", /if \(!siteKey\) return "";/.test(bot));
const csp = read("netlify.toml");
check("the site's own rules let the bot check load, and only from its one address", /script-src 'self' https:\/\/challenges\.cloudflare\.com[;"]/.test(csp) && /frame-src https:\/\/challenges\.cloudflare\.com[;"]/.test(csp));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll form guard checks passed (offline).");
process.exit(failures ? 1 : 0);
