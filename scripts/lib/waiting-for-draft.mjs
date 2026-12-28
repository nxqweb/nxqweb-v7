// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// The Receptionist tab is different: its whole gateway stays null (src/lib/receptionistConfig.ts) until draft 60 is applied, so none of its calls can run before that.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/lib/accountUsage.ts": ["get_my_ai_allowance"], // draft 54
  "src/components/OwnerAiAllowances.tsx": ["owner_get_ai_allowances", "owner_save_ai_allowances"], // draft 54
  "src/lib/planLimit.ts": ["get_my_ai_allowance"], // draft 54
  "src/lib/accountContact.ts": ["update_my_contact_details"], // draft 61
  "src/lib/siteAssistantAi.ts": ["get_my_assistant_ai", "save_my_assistant_ai"], // draft 56, and siteAssistantAiOn is off
  "supabase/functions/answer-site-question/ai.ts": ["site_assistant_ai_on", "site_assistant_ai_context", "site_assistant_ai_note", "nxq_ai_hold", "nxq_ai_settle"], // drafts 54 and 56, and SITE_ASSISTANT_AI_ENABLED is off
  "supabase/functions/build-business-website/index.ts": ["nxq_site_drawing_get"], // draft 62; only asked for a plan with a drawn home page, and those need the table of the same draft
  "src/lib/receptionistSupabaseGateway.ts": [ // draft 60
    "client_block_my_receptionist_caller", "client_delete_my_calendar_event", "client_delete_my_note", "client_end_my_calendar_link", "client_mark_my_receptionist_call", "client_my_calendar_link_since",
    "client_my_receptionist_calls", "client_my_summary", "client_new_my_calendar_link", "client_save_my_calendar_event", "client_save_my_note", "client_save_my_receptionist_options",
    "client_save_my_receptionist_setup", "client_my_calendar_connections", // the last one is draft 84
  ],
  "supabase/functions/ingest-stripe-webhook/index.ts": ["nxq_connect_paying_client"], // draft 86; without it a paid payment page is left alone and the owner connects the customer by hand
  "src/lib/orderPages.ts": ["get_my_commerce_orders_page", "get_my_commerce_order_numbers", "get_my_commerce_store_numbers"], // draft 89; without it the older functions that answer everything are asked
  "src/lib/places.ts": ["my_places", "save_my_place_rules", "place_my_booking_person", "place_my_order", "place_my_customer_request", "place_my_booking_request", "place_my_lead"], // draft 90; without my_places there are no locations, so nothing that calls the others is shown
  "src/lib/dataDeletion.ts": ["confirm_current_account_deletion"], // draft 64
  "src/components/DeleteMyData.tsx": ["cancel_current_account_deletion"], // draft 64
  "src/components/DataDeletionCard.tsx": ["owner_data_deletions"], // draft 64
};
// Draft files whose NEW tables are already read by code that refuses to run without them, or that goes on as if they were empty (scripts/test-select-columns-exist.mjs and validate-autonomy-ops-wave23-contract.mjs read them).
export const DRAFTS_WITH_TABLES_IN_USE = ["docs/drafts/migrations/60_receptionist_tab.sql", "docs/drafts/migrations/62_site_designs.sql"];
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);

// The same for a column: the code must work when the read fails. scripts/test-select-columns-exist.mjs checks the draft really adds it, and fails once it is in a migration.
export const COLUMNS_WAITING_FOR_DRAFT = [
];
