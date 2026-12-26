// The automatic messages on the client portal, shown in plain words (src/lib/plainMessages.ts), and the pages a client is offered. Offline.
// Found 2026-12-26 on a store client's portal: 27 copies of "missing onboarding information: desired_style" about a website they never bought, and the company's old name.
import fs from "node:fs";
import { plainAutomaticText, tidyMessages, tidyNotices } from "../src/lib/plainMessages.ts";
import { missingKeys, missingWords } from "../src/lib/missingBuildAnswers.ts";
import { fitsClient, pageGroups, tabsFor } from "../src/lib/portalTabs.ts";
import { commerceQuickLinks, portalQuickLinks } from "../src/lib/quickLinks.ts";
import { homeNextStep } from "../src/lib/homeNextStep.ts";
import { startingProducts } from "../src/lib/accountUsage.ts";
import { nextStepCard, provenSteps } from "../src/lib/commerceLaunchGuide.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const plain = (text) => plainAutomaticText(text, "Terium");

// ---------- the words ----------
const old = [
  "Action needed: Complete the missing onboarding information: desired_style.",
  "Action needed: Complete the missing onboarding information: contact_phone, desired_style.",
  "Action needed: Please complete your onboarding information.",
  "Your project is approved. NXQ has started your onboarding workflow and will show your next required step in the Client Portal.",
  "Your NXQ Commerce plan is approved. Your Commerce setup workspace is ready. Open Commerce Setup to define the storefront design, scrolling, checkout, fulfillment, and launch requirements.",
  "Your Terium Commerce plan is approved. We found an existing website at https://shop.example, so your Commerce setup is ready with that information prefilled. Open Commerce Setup to choose how Terium should rebuild, replace, or safely migrate it.",
  "NXQ needs a few Commerce setup revisions before the storefront build can begin.",
  "Your Commerce setup is approved and ready for the storefront build phase.",
  "NXQ needs more setup information — Opening hours: Are you open on Sundays?",
  "Your uploaded file could not be released after security scanning and remains restricted. NXQ has been notified.",
  "Your uploaded file passed security scanning and is now available.",
  "Your deletion request was received. NXQ requires identity verification before any destructive account action.",
  "NXQ reviewed your website setup and could not approve it at this time: The project was not accepted. Please contact NXQX-Web support if you believe this decision was made in error.",
  "NXQ paused this change because a safe automated path is not currently available.",
  "NXQ accepted your change request and queued safe automated work.",
  "Your requested website change passed its build stage and has a preview.",
  "Your website change has been published successfully.",
];
const jargon = /NXQ|onboarding|desired_style|contact_phone|workflow|workspace|storefront|automated|security scanning|restricted|destructive|Client Portal|Commerce|phase|—/;
const bad = old.map(plain).filter((text) => jargon.test(text));
check("every automatic message ever sent reads as plain words, without the old company name", bad.length === 0, bad.join(" | "));
check("the missing answers are named, not their database names", plain(old[1]) === `We still need ${missingWords(missingKeys(["contact_phone", "desired_style"]))} before we can build your website. Please send it to us in a message.`);
check("facts inside a message stay", plain(old[5]).includes("https://shop.example") && plain(old[8]) === "We need one more detail from you. Opening hours: Are you open on Sundays?" && plain(old[12]).includes("Please contact Terium support"));
check("addresses with the old name keep working, because only words are changed", plain("See https://nxq-client-1.netlify.app or write to NXQweb@example.com, NXQ.example and @NXQ.") === "See https://nxq-client-1.netlify.app or write to NXQweb@example.com, NXQ.example and @NXQ.");
check("an unknown message is left as it is", plain("Your website is live.") === "Your website is live.");
check("no message promises something new", !/free|guarantee|\bsoon\b/i.test(old.map(plain).join(" ")));

// ---------- the list ----------
const at = (day) => `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`;
const say = (sender_type, message, day) => ({ id: `${sender_type}${day}`, sender_type, message, created_at: at(day) });
const list = [say("system", old[0], 24), say("client", "Is NXQ open? Action needed: call me", 22), say("system", old[0], 21), say("system", old[1], 18), say("owner", "hello from NXQ", 17), say("system", old[3], 1)];
const website = tidyMessages(list, { website: true, companyName: "Terium" });
check("a website client sees the newest reminder once, not a row of copies", website.map((m) => m.id).join() === "system24,client22,owner17,system1");
check("what a person typed is never changed", website[1].message === list[1].message && website[2].message === "hello from NXQ");
check("a client without a website sees no reminder about one", tidyMessages(list, { website: false, companyName: "Terium" }).map((m) => m.id).join() === "client22,owner17,system1");
check("the messages themselves are not changed", list[0].message === old[0]);
check("the same notice shows once", tidyNotices([{ subject: "Your uploaded file needs attention", body: old[9] }, { subject: "Your uploaded file needs attention", body: old[9] }, { subject: null, body: "x" }], "Terium").length === 2);
const portal = read("src/pages/ClientPortal.tsx");
check("the portal home and the notifications page both use it", /shownMessages\.map\(/.test(portal) && /tidyNotices\(/.test(portal) && /tidyNotices\(/.test(read("src/pages/ClientNotificationPreferences.tsx")));
check("the request for a missing answer is only for a client with a website", /homeReady && needsSiteAnswers && !setupIsOpen \? <MissingBuildAnswers/.test(portal));

// ---------- pages that fit ----------
const has = (extra) => ({ website: false, store: false, booking: false, members: false, receptionist: false, ...extra });
const links = [...portalQuickLinks, ...commerceQuickLinks];
const store = tabsFor(has({ store: true }));
const storePages = pageGroups(links, store);
const storeHrefs = storePages.flatMap((group) => group.links.map((link) => link.href));
check("a store client is not sent to pages about a website", !storeHrefs.some((href) => /^\/client\/(business|domain|health|journey|history|shield)/.test(href)), storeHrefs.join(" "));
check("a store client keeps the store, the account, files and reviews", commerceQuickLinks.every((link) => storeHrefs.includes(link.href)) && ["/client/files", "/client/reviews", "/client/account", "/client/billing"].every((href) => storeHrefs.includes(href)));
const both = pageGroups(links, tabsFor(has({ website: true, store: true })));
check("a client with a website and a store misses nothing, and sees each page once", both.flatMap((group) => group.links).length === links.length && new Set(both.flatMap((group) => group.links)).size === links.length);
check("the groups carry the names of the tabs", storePages.map((group) => group.label).join() === "Store,Account,Also for you");
check("Shield comes for stores too, once the form guard watches their forms", tabsFor(has({ store: true }), { formGuard: true }).some((tab) => tab.key === "shield") && fitsClient("/client/shield", tabsFor(has({ store: true }), { formGuard: true })));

// ---------- no two cards that disagree ----------
const journey = { stage_key: "launch", stage_title: "t", stage_detail: "d", next_action: { owner: "nxq", title: "", detail: "", href: "/client/health" } };
check("nothing says 'no action needed' above a website that waits for the client's look, or on a cancelled plan", homeNextStep(journey, null) !== null && homeNextStep(journey, null, { lookOpen: true }) === null && homeNextStep(journey, null, { cancelled: true }) === null);

// ---------- the store says what is true ----------
const open = provenSteps([], { status: "active", products: 1 });
check("an open store is not told to start with step 1", nextStepCard(open, 1).step.id === "photos" && open.join() === "setup,product,live,open");
check("a new store still starts with step 1", nextStepCard(provenSteps([], { status: "setup_pending", products: 0 }), 0).step.id === "setup");
check("steps ticked by hand stay ticked", provenSteps(["photos"], {}).join() === "photos");
const first = startingProducts({ start_products_left: 499, products_total: 1, monthly_product_limit: 75 });
check("the first 500 products are explained", first.value === "1 of your first 500" && /do not count against your monthly limit/.test(first.note) && /75 new ones a month/.test(first.note));
check("after the first 500, or before the database knows them, the monthly number is back", startingProducts({ start_products_left: 0, products_total: 600, monthly_product_limit: 75 }) === null && startingProducts({ monthly_product_limit: 75 }) === null);

if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");
