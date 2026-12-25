// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
  "src/lib/accountContact.ts": ["update_my_contact_details"], // draft 61
  "src/components/PlanPayCard.tsx": ["current_client_payment_options"], // draft 55
  "src/components/PaymentReceipts.tsx": ["current_client_payment_receipts"], // draft 55
  "src/components/OwnerPlanPaymentSettings.tsx": ["owner_plan_payment_settings"], // draft 55
  "src/components/OwnerFirstPayment.tsx": ["owner_set_payment_tax"], // draft 55
};
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);
