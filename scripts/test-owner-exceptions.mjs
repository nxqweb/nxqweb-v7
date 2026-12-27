// Offline test: the number on the Exception Center and the owner home counts only what the owner can act on, once each. Nothing is hidden: test accounts and things that wait stay in the list.
import fs from "node:fs";
import { REPEATED_ESCALATIONS, sortExceptions } from "../src/lib/ownerExceptions.ts";

let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; };
const item = (id, extra = {}) => ({ id, client_id: "real", source: "automation", severity: "high", status: "failed", title: "", summary: "", type: "x", ...extra });
const sorted = sortExceptions([
  item("stuck"), item("test", { client_id: "made-up" }), item("unpaid", { status: "waiting_on_billing", severity: "warning" }), item("host", { status: "provider_blocked", severity: "warning" }),
  item("small", { source: "maintenance", severity: "warning", status: "open" }), item("big", { source: "maintenance", severity: "critical", status: "open" }), item("file", { source: "escalation", severity: "critical", status: "open" }),
  item("test-file", { source: "escalation", client_id: "made-up", severity: "critical" }),
], new Set(["made-up"]));
const ids = (list) => list.map((one) => one.id).join();
check("only real clients' stuck work, blocked hosting, serious alerts and caught files need the owner, worst first", ids(sorted.act) === "big,file,stuck,host");
check("a client who has not paid and a small alert wait by themselves", ids(sorted.waiting) === "unpaid,small");
check("test accounts are kept apart, and nothing is lost", ids(sorted.tests) === "test-file,test" && sorted.act.length + sorted.waiting.length + sorted.tests.length === 8);
check("nothing to do means zero", sortExceptions([], new Set()).act.length === 0);

const read = (file) => fs.readFileSync(file, "utf8");
const reader = read("src/lib/ownerExceptionsRead.ts"); const page = read("src/pages/OwnerExceptionCenter.tsx"); const home = read("src/components/OwnerCommandCenter.tsx");
check("the alarm for a job that used up its tries is not counted again next to the job itself", REPEATED_ESCALATIONS.includes("automation_job_exhausted") && reader.includes('.not("escalation_type", "in"'));
check("both pages show the same number", page.includes("data.act.length") && home.includes("exceptions?.act.length") && [page, home].every((text) => text.includes("readOwnerExceptions") && !text.includes("needs_owner_attention")));
check("when a part cannot be read, the owner home shows no number instead of one that is too low", home.includes('setExceptionState(exceptionResult.failed ? "error" : "ready")'));
check("reading never changes a record", !/\.(update|delete|insert|upsert)\(/.test(reader));
if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");
