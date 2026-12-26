// Guards that the TEMPORARY owner "Activate billing (no charge)" test helper on /owner/billing is GONE (removed 2026-12-21, audit P0: left in, it was a
// one-click way to give paid plans away). This script used to guard the helper itself; it now makes sure it never comes back by accident.
import fs from "node:fs";

let failures = 0;
function check(name, ok, detail = "") {
  if (ok) console.log(`PASS  ${name}`);
  else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); }
}
const page = fs.readFileSync("src/pages/OwnerBillingLifecycle.tsx", "utf8");
const checklist = fs.readFileSync("docs/LAUNCH_HARDENING_CHECKLIST.md", "utf8");
const change = page.slice(page.indexOf("async function changeBillingState"), page.indexOf("async function recordPayment"));

check("the helper section and its markers are gone", !page.includes("TEMPORARY-TEST-ACTIVATION") && !page.includes("testActivationClients"));
check("no button on the billing page activates billing for free", !/Activate billing \(no charge\)/.test(page) && !/changeBillingState\(client, "active"/.test(page));
check("no action on the billing page writes the complimentary provider any more", !/"complimentary"/.test(page) && /next_billing_provider: client\.billing_provider \|\| "manual"/.test(change));
check("the remaining billing changes still go through the guarded owner function with a confirm", change.includes('rpc("owner_set_client_billing_state"') && change.includes("window.confirm") && change.includes("does not charge money"));
check("the Stripe customer links card still gets the status and qa_only it needs", /billing_frozen_at, status, qa_only/.test(page) && /<OwnerStripeCustomerLinks clients=\{clients\} \/>/.test(page));
check("the launch checklist marks the removal done", /- \[x\] \*\*Remove the owner "Activate billing \(no charge\)" test button\*\*/.test(checklist));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll temporary owner activation removal checks passed.");
process.exit(failures ? 1 : 0);
