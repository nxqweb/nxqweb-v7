// The top of the client's portal home: one card that says what happens now (src/lib/homeNextStep.ts) and the few warnings that may interrupt (src/lib/homeWarnings.ts).
import fs from "node:fs";
import { HOME_STAGES, homeNextStep, websiteLink } from "../src/lib/homeNextStep.ts";
import { homeWarnings } from "../src/lib/homeWarnings.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const journey = (stage_key, action = {}) => ({
  stage_key, stage_title: "Database title", stage_detail: "Database detail", progress_percent: 50, attention_required: false,
  next_action: { owner: "nxq", title: "Internal title", detail: "Internal detail", href: "/client/health", ...action }, milestones: [], requirements: [],
});
const states = (step) => step.stages.map((stage) => stage.state).join(" ");

// ---------- the card ----------
check("while the setup is open, stopped, unknown or unread there is no card (the setup card or the notice speaks instead)", ["setup", "stopped", "something_new"].every((stage) => homeNextStep(journey(stage), null) === null) && homeNextStep(null, null) === null);
check("each stage lights up its own step, and a live website has them all done", states(homeNextStep(journey("review"), null)) === "done now next next" && ["plan", "build", "launch"].every((stage) => states(homeNextStep(journey(stage), null)) === "done done now next") && states(homeNextStep(journey("care"), null)) === "done done done done");
check("there are four stages, from telling us to live", HOME_STAGES.join(", ") === "Tell us, We check it, We build it, Live");
check("while Terium has the work it says so, asks for nothing and shows no button", ["review", "plan", "build", "launch"].every((stage) => { const step = homeNextStep(journey(stage), "https://example.com"); return step.kicker === "We are on it" && !step.yourTurn && step.button === null; }));
check("the team's own wording never reaches the card while Terium has the work", ["review", "plan", "build", "launch", "care"].every((stage) => !/Internal|Database/.test(JSON.stringify(homeNextStep(journey(stage), null)))));
const paused = homeNextStep(journey("paused"), null);
check("a paused project keeps the database's own words, so nothing is guessed", paused.title === "Database title" && paused.detail === "Database detail");
const yours = homeNextStep(journey("launch", { owner: "client", title: "Point your domain", detail: "Add one record.", href: "/client/domain" }), null);
check("when it is the client's turn the card says so, says what, and has one button there", yours.kicker === "Your next step" && yours.yourTurn && yours.title === "Point your domain" && yours.button.href === "/client/domain" && yours.button.outside === false);
check("a button never leads to the page it is on", homeNextStep(journey("review", { owner: "client", href: "/client" }), null).button === null);
const live = homeNextStep(journey("care"), "https://maple.example");
check("a live website gets one button that opens it", live.title === "Your website is live" && live.button.outside && live.button.href === "https://maple.example/");
check("without a known address there is no button instead of a dead one", homeNextStep(journey("care"), null).button === null);
check("only a normal https address becomes a link", websiteLink(" https://a.example/x ") === "https://a.example/x" && ["javascript:alert(1)", "http://a.example", "data:text/html,x", "a.example", "", null, 7, {}].every((value) => websiteLink(value) === null));

// ---------- the warnings ----------
const warn = (billing, health, alreadyOnTop = "") => homeWarnings({ billing, health, alreadyOnTop });
check("everything fine, still being set up or unread says nothing", warn("active", "healthy").length === 0 && warn("not_configured", "setup").length === 0 && warn(null, null).length === 0 && warn("something_new", "something_new").length === 0);
check("a late, open or stopped payment is said once, with a way to billing", ["past_due", "freeze_review", "frozen"].every((state) => { const list = warn(state, null); return list.length === 1 && list[0].href === "/client/billing"; }));
check("when the card on top already sends the client to billing it is not said twice", warn("past_due", null, "/client/billing").length === 0);
check("a website problem leads to what we found", ["needs_attention", "watching"].every((state) => warn(null, state)[0]?.href === "/client/health"));
check("a payment and a website problem both show, the payment first", warn("frozen", "needs_attention").map((item) => item.href).join(" ") === "/client/billing /client/health");
check("a late payment is never told that the website is off", !/switched off now|offline|taken down/i.test(JSON.stringify([warn("past_due", null), warn("freeze_review", null)])));

// ---------- wiring ----------
const top = read("src/components/ClientPortalTopCards.tsx");
const page = read("src/pages/ClientPortal.tsx");
check("the card reads again when something on the page was sent, so it never says the old thing", top.includes("addEventListener(PORTAL_CHANGED, again)") && top.includes("removeEventListener(PORTAL_CHANGED, again)") && (page.match(/tellPortalChanged\(\);/g) || []).length >= 1);
check("no setup card flashes up before the account is read", /const requestCardShown = homeReady && /.test(page));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll home next step checks passed.");
process.exit(failures ? 1 : 0);
