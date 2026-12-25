// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/lib/accountUsage.ts": ["get_my_ai_allowance"], // draft 54
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
  "src/lib/accountContact.ts": ["update_my_contact_details"], // draft 61
  "src/lib/siteAssistantAi.ts": ["get_my_assistant_ai", "save_my_assistant_ai"], // draft 56, and siteAssistantAiOn is off
  "supabase/functions/answer-site-question/ai.ts": ["site_assistant_ai_on", "site_assistant_ai_context", "site_assistant_ai_note", "nxq_ai_hold", "nxq_ai_settle"], // drafts 54 and 56, and SITE_ASSISTANT_AI_ENABLED is off
  "src/components/PlanPayCard.tsx": ["current_client_payment_options"], // draft 55
  "src/components/PaymentReceipts.tsx": ["current_client_payment_receipts"], // draft 55
  "src/components/OwnerPlanPaymentSettings.tsx": ["owner_plan_payment_settings"], // draft 55
  "src/components/OwnerFirstPayment.tsx": ["owner_set_payment_tax"], // draft 55
  "src/components/OwnerHouseSite.tsx": ["owner_house_site_overview", "owner_watch_house_site"], // draft 57
};
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);

// The same for a column: the code must work when the read fails. scripts/test-select-columns-exist.mjs checks the draft really adds it, and fails once it is in a migration.
export const COLUMNS_WAITING_FOR_DRAFT = [
  { file: "supabase/functions/run-website-maintenance/index.ts", column: "clients.house_account", draft: "57_house_site.sql" },
];

// The same for a whole table that only a function reads. scripts/test-select-columns-exist.mjs checks the draft really creates it, and fails once it is in a migration.
export const TABLES_WAITING_FOR_DRAFT = [
  { file: "supabase/functions/prepare-build-plan/index.ts", table: "nxq_site_designs", draft: "59_site_designs.sql" },
];
