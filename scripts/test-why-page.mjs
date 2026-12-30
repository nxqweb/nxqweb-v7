// Offline test: the Why Terium page (/why, words in src/lib/whyTerium.ts) says only what the product does today. Every reason and every "we do" line names a place in the code that does it.
// Take that part of the product away, switch it off or change a number, and this test fails until the page is changed too.
import fs from "node:fs";
import { FONT_FILES, DESIGN_FIELDS, LOGO_SPOT_CHOICES, SCENE_CHOICES } from "../supabase/functions/_shared/design-mixer.mjs";
import { infoPages } from "../src/lib/legalContent.ts";
import { clientResults } from "../src/lib/socialProof.ts";
import * as words from "../src/lib/whyTerium.ts";

let failed = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${detail}`}`); if (!ok) failed += 1; };
const read = (file) => fs.readFileSync(file, "utf8");
const has = (file, ...parts) => { const text = read(file); return parts.every((part) => text.includes(part)); };
const legal = (slug, line) => JSON.stringify(infoPages[slug]).includes(line);

const proof = {
  job: () => has("src/pages/ClientPortal.tsx", "Five short steps, about 10 minutes", "setup-wizard-preview") && has("supabase/functions/build-business-website/index.ts", "finishPageBase64"),
  first: () => has("src/pages/ClientPortal.tsx", "before you pay anything") && has("src/pages/PortalSignup.tsx", "You pay when you like what you see."),
  "own-look": () => DESIGN_FIELDS.opening.options.length === 5 && Object.keys(FONT_FILES).length === 6 && SCENE_CHOICES.length === 9 && LOGO_SPOT_CHOICES.length > 5 && has("supabase/functions/prepare-build-plan/index.ts", "finishDesign("),
  found: () => has("supabase/functions/_shared/page-text.mjs", "export function applyPageText") && has("templates/business-v2/index.html", 'href="#main-content">Skip to content', 'name="viewport"'),
  see: () => has("src/pages/ClientBusinessChanges.tsx", "Ask for a change here and see how far it is.") && has("src/pages/ClientValueHistory.tsx", "Every launch, check-up, change and report for your website, with its date.") && has("src/pages/ClientWebsiteHealth.tsx", "Every check we really ran"),
  yours: () => has("src/lib/appConfig.ts", "You buy your domain in your own name and keep it.") && legal("terms", "You keep ownership of the text, photos, logos") && has("src/pages/ClientSecurityPrivacy.tsx", "<MyDataCopy />") && has("src/components/ClientCancelRequest.tsx", "You can ask to cancel any time."),
  start: () => has("src/lib/productCatalog.ts", "Hosting, SSL, and baseline maintenance"),
  care: () => has("src/lib/houseSite.ts", "uptime_check") && has("src/lib/productCatalog.ts", "Monthly website health report"),
  changes: () => has("src/lib/productCatalog.ts", "Client portal and update requests"),
  customers: () => has("src/lib/productCatalog.ts", "Lead/contact form") && fs.existsSync("src/pages/ClientBusinessLeads.tsx") && fs.existsSync("templates/business-v2/lead-form.js"),
  address: () => has("src/lib/appConfig.ts", "We show you the settings, connect it and keep an eye on it."),
};
for (const line of [...words.reasons, ...words.shares]) check(`"${line.title ?? line.task}" has its proof in the product`, Boolean(proof[line.key]?.()));
check("no proof is left over from a line that is gone", Object.keys(proof).every((key) => [...words.reasons, ...words.shares].some((line) => line.key === key)));
check("what we say we never do is what our terms and privacy page say", legal("terms", "we cannot promise search rankings, visitors, leads or sales") && legal("privacy", "We do not sell your personal information.") && legal("privacy", "This only runs with the visitor's consent"));
check("the empty place for client results is described as empty only while it is empty", clientResults.length === 0 || !words.straight.some((item) => item.body.includes("stays empty")));
check("the plans page really says what is open and what is coming", has("src/pages/PublicPlans.tsx", "Coming later (planned, not available yet)", "signup stays closed until each experience is ready"));

const all = JSON.stringify(words);
const loud = /\$|%|\bbest\b|cheapest|guarantee|award|certified|number one|#1|leading|trusted by|government|\bunlimited\b|24\/7|OpenAI|ChatGPT|Wix|Squarespace|Shopify|WordPress|GoDaddy|receptionist/i;
check("no prices, no big words, no other companies, nothing that is not open yet", !loud.test(all), loud.exec(all)?.[0]);
check("PLANTED BUG caught: a price or a promise sneaks in", loud.test(`${all} Guaranteed first place for $5`));
check("the page says when we are not the right choice", words.notForYou.length >= 3 && has("src/pages/PublicWhy.tsx", "When we are not the right choice.", "Ask us the hard questions."));
const app = read("src/App.tsx");
check("every link on the page goes to a page that is there", words.reasons.every(({ href }) => { const [path, spot] = href.split("#"); return app.includes(`path === "${path}"`) && (!spot || read("src/pages/PublicHome.tsx").includes(`id="${spot}"`)); }));
check("a link to a spot on the home page ends up there, although the page is drawn after the browser looked for it", has("src/pages/PublicHome.tsx", "useSpotFromAddress();", "scrollIntoView()"));
check("people find it: the home page, the bottom of every public page and the not-found page link to it", ["src/pages/PublicHome.tsx", "src/components/PublicFooterLinks.tsx", "src/pages/NotFound.tsx"].every((file) => has(file, 'href="/why"')));
console.log(failed ? `\n${failed} check(s) failed.` : "\nAll Why Terium page checks passed (offline).");
process.exit(failed ? 1 : 0);
