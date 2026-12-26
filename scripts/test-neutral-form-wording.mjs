// Guards two things: (1) the client-facing signup/setup forms do not hint that the product is only for tree services (the owner serves any business),
// (2) the setup form is offered right on the client home, and the card on top never sends a client to the page they are already on.
import fs from "node:fs";
import { homeNextStep } from "../src/lib/homeNextStep.ts";

let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; };
const read = (p) => fs.readFileSync(p, "utf8");

const formFiles = ["src/pages/PortalSignup.tsx", "src/lib/productCatalog.ts", "src/pages/ClientBusinessLocations.tsx"];
for (const f of formFiles) check(`${f} has no tree-service example text`, !/tree|storm|stump|Oroville|Chico/i.test(read(f)));

const portal = read("src/pages/ClientPortal.tsx");
const forms = portal.split("\n").filter((l) => /placeholder/.test(l)).join("\n");
check("ClientPortal.tsx setup-sheet placeholders have no tree-service example text", !/tree|storm|stump|Oroville|Chico/i.test(forms));
check("ClientPortal.tsx plan blurb does not name only tree services", !/contractors, tree services/.test(portal));
check("the setup sheet section has the jump target id", portal.includes('id="website-setup-sheet"'));
const journey = (stage_key, href) => ({ stage_key, stage_title: "", stage_detail: "", progress_percent: 0, attention_required: true, next_action: { owner: "client", title: "One thing", detail: "Do it", href }, milestones: [], requirements: [] });
check("while the setup is open the card on top steps aside for the setup card, and no button leads to the page it is on", homeNextStep(journey("setup", "/client"), null) === null && homeNextStep(journey("review", "/client"), null).button === null && homeNextStep(journey("launch", "/client/domain"), null).button.href === "/client/domain");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll neutral wording checks passed.");
process.exit(failures ? 1 : 0);
