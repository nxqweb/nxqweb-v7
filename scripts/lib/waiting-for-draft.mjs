// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// The Receptionist tab is different: its whole gateway stays null (src/lib/receptionistConfig.ts) until draft 60 is applied, so none of its calls can run before that.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
  "src/lib/accountContact.ts": ["update_my_contact_details"], // draft 61
  "src/lib/siteAssistantAi.ts": ["get_my_assistant_ai", "save_my_assistant_ai"], // draft 56, and siteAssistantAiOn is off
  "supabase/functions/answer-site-question/ai.ts": ["site_assistant_ai_on", "site_assistant_ai_context", "site_assistant_ai_note", "nxq_ai_hold", "nxq_ai_settle"], // drafts 54 and 56, and SITE_ASSISTANT_AI_ENABLED is off
  "src/components/PlanPayCard.tsx": ["current_client_payment_options"], // draft 55
  "src/components/PaymentReceipts.tsx": ["current_client_payment_receipts"], // draft 55
  "src/components/OwnerPlanPaymentSettings.tsx": ["owner_plan_payment_settings"], // draft 55
  "src/components/OwnerFirstPayment.tsx": ["owner_set_payment_tax"], // draft 55
  "src/lib/receptionistSupabaseGateway.ts": [ // draft 60
    "client_block_my_receptionist_caller", "client_delete_my_calendar_event", "client_delete_my_note", "client_end_my_calendar_link", "client_mark_my_receptionist_call", "client_my_calendar_link_since",
    "client_my_receptionist_calls", "client_my_summary", "client_new_my_calendar_link", "client_save_my_calendar_event", "client_save_my_note", "client_save_my_receptionist_options",
  ],
  "src/components/OwnerHouseSite.tsx": ["owner_house_site_overview", "owner_watch_house_site"], // draft 57
};
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);

// The same for a column: the code must work when the read fails, or sit behind a switch that stays null until the draft is applied (src/lib/receptionistConfig.ts). scripts/test-select-columns-exist.mjs checks the draft really adds it, and fails once it is in a migration.
export const COLUMNS_WAITING_FOR_DRAFT = [
  { file: "supabase/functions/run-website-maintenance/index.ts", column: "clients.house_account", draft: "57_house_site.sql" },
  ...["business_line", "ask_for", "client_minute_limit", "retention_days", "block_spam"].map((name) => ({ file: "src/lib/receptionistSupabaseGateway.ts", column: `receptionist_settings.${name}`, draft: "60_receptionist_tab.sql" })),
];
// And for a whole table. The same test checks that the draft creates it with every column the code reads.
export const TABLES_WAITING_FOR_DRAFT = [
  { file: "src/lib/receptionistSupabaseGateway.ts", table: "client_notes", draft: "60_receptionist_tab.sql" },
  { file: "src/lib/receptionistSupabaseGateway.ts", table: "client_calendar_events", draft: "60_receptionist_tab.sql" },
];
