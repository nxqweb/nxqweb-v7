// Offline checks: a website plan reads like text on the owner's pages, never like code (src/lib/readablePlan.ts).
import fs from "node:fs";
import { readablePlan } from "../src/lib/readablePlan.ts";
let failed = 0; const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failed += 1; };
const plan = {
  goals: "One page\n\nOpen all day", version: "v4", generated_by: "worker", reviews: [], page_copy: {}, services: ["Drain cleaning", "Water heaters"],
  source: { client_intake_id: "0e92", input_fingerprint: "6c65", owner_approval_required: true }, site_options: { seo: false, theme_key: "", design: { fonts: "sharp" } },
  service_details: [{ name: "Drains", price: 90 }], nothing: null,
};
const parts = readablePlan(plan); const all = JSON.stringify(parts); const body = (title) => parts.find((part) => part.title === title)?.body;
check("empty parts and our own bookkeeping are left out", parts.map((part) => part.title).join() === "Goals,Services,Source,Site options,Service details" && !/6c65|0e92|worker|v4/.test(all));
check("lists, yes and no, and parts inside parts read as lines", body("Services") === "- Drain cleaning\n- Water heaters" && body("Source") === "Owner approval required: Yes" && body("Site options") === "Seo: No\nDesign:\n  Fonts: sharp" && body("Service details") === "- Name: Drains\n  Price: 90");
check("the client's own line breaks stay", body("Goals") === plan.goals);
for (const page of ["OwnerPortal", "OwnerCommerceBuildQueue"]) check(`${page} shows no code`, !/<pre[^>]*>\{JSON|JSON\.stringify\(value, null, 2\)/.test(fs.readFileSync(`src/pages/${page}.tsx`, "utf8")));
if (failed) process.exit(1);
