// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// The Receptionist tab is different: its whole gateway stays null (src/lib/receptionistConfig.ts) until draft 60 is applied, so none of its calls can run before that.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/lib/accountUsage.ts": ["get_my_ai_allowance"], // draft 54
  "src/components/OwnerAiAllowances.tsx": ["owner_get_ai_allowances", "owner_save_ai_allowances"], // draft 54
  "src/lib/planLimit.ts": ["get_my_ai_allowance"], // draft 54
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
  "src/lib/accountContact.ts": ["update_my_contact_details"], // draft 61
  "src/lib/siteAssistantAi.ts": ["get_my_assistant_ai", "save_my_assistant_ai"], // draft 56, and siteAssistantAiOn is off
  "supabase/functions/answer-site-question/ai.ts": ["site_assistant_ai_on", "site_assistant_ai_context", "site_assistant_ai_note", "nxq_ai_hold", "nxq_ai_settle"], // drafts 54 and 56, and SITE_ASSISTANT_AI_ENABLED is off
  "src/components/PlanPayCard.tsx": ["current_client_payment_options"], // draft 55
  "src/lib/myDataReader.ts": ["current_client_payment_receipts"], // draft 55
  "src/components/PaymentReceipts.tsx": ["current_client_payment_receipts"], // draft 55
  "src/components/OwnerPlanPaymentSettings.tsx": ["owner_plan_payment_settings"], // draft 55
  "src/components/OwnerFirstPayment.tsx": ["owner_set_payment_tax", "owner_record_payment"], // drafts 55 and 69
  "src/components/OwnerPaymentDates.tsx": ["owner_payment_dates", "owner_set_next_payment", "owner_record_payment"], // draft 69
  "src/components/OneTimeAmounts.tsx": ["current_client_next_payment"], // draft 69
  "src/components/OwnerChangeRequests.tsx": ["owner_waiting_change_requests", "owner_decide_change_request"], // draft 70
  "src/pages/ClientBusinessChanges.tsx": ["answer_current_client_change_request"], // draft 70
  "src/lib/bookingEmails.ts": ["get_my_booking_customer_emails", "set_my_booking_customer_emails", "get_public_booking_emails"], // draft 72
  "src/components/SitePreviewCard.tsx": ["current_client_site_look", "decide_current_client_site_look"], // draft 73
  "src/components/OwnerSiteLooks.tsx": ["owner_site_looks", "owner_put_website_online"], // draft 73
  "src/lib/receptionistSupabaseGateway.ts": [ // draft 60
    "client_block_my_receptionist_caller", "client_delete_my_calendar_event", "client_delete_my_note", "client_end_my_calendar_link", "client_mark_my_receptionist_call", "client_my_calendar_link_since",
    "client_my_receptionist_calls", "client_my_summary", "client_new_my_calendar_link", "client_save_my_calendar_event", "client_save_my_note", "client_save_my_receptionist_options",
  ],
  "src/lib/staffDoor.ts": ["my_staff_access", "staff_do", "accept_staff_invite"], // draft 76, and staffLoginsOn is off
  "src/lib/teamApi.ts": ["client_team", "client_invite_staff", "client_cancel_staff_invite", "client_change_staff", "client_remove_staff", "client_set_staff_two_step"], // draft 76, and staffLoginsOn is off
  "src/components/StaffPortal.tsx": ["staff_leave"], // draft 76, and staffLoginsOn is off
  "src/components/OwnerStaffSeats.tsx": ["owner_staff_seats", "owner_save_staff_seats"], // draft 76
  "src/components/OwnerHouseSite.tsx": ["owner_house_site_overview", "owner_watch_house_site"], // draft 57
  "src/components/OwnerCaughtFiles.tsx": ["owner_caught_files", "owner_retry_file_checks"], // draft 59
  "src/lib/storePhotoUpload.ts": ["current_client_register_store_photo", "list_my_store_photos", "hide_my_store_photo_notice"], // draft 59
  "supabase/functions/_shared/file-check.ts": ["finish_client_file_check", "nxq_leftover_upload_copies"], // draft 59
  "supabase/functions/check-my-upload/index.ts": ["claim_client_file_check"], // draft 59
  "src/lib/dataDeletion.ts": ["confirm_current_account_deletion"], // draft 64
  "src/components/DeleteMyData.tsx": ["cancel_current_account_deletion"], // draft 64
  "src/components/DataDeletionCard.tsx": ["owner_data_deletions"], // draft 64
  "src/lib/storeShelf.ts": ["get_public_store_shelf_part", "get_public_store_products"], // draft 77
  "src/pages/OwnerCommerceUsage.tsx": ["owner_set_store_limits"], // draft 77
  "supabase/functions/remove-locked-file/index.ts": ["finish_locked_file_removal"], // draft 59
  "src/lib/ownPageWordsCalls.ts": ["get_my_page_words", "save_my_page_words", "get_my_location_pages", "save_my_location_page"], // draft 75
};
// Draft files whose NEW tables are already read by code that refuses to run without them, or that goes on as if they were empty (scripts/test-select-columns-exist.mjs and validate-autonomy-ops-wave23-contract.mjs read them).
export const DRAFTS_WITH_TABLES_IN_USE = ["docs/drafts/migrations/59_photo_safety_gate.sql", "docs/drafts/migrations/60_receptionist_tab.sql", "docs/drafts/migrations/62_site_designs.sql", "docs/drafts/migrations/75_page_words.sql"];
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);

// The same for a column: the code must work when the read fails. scripts/test-select-columns-exist.mjs checks the draft really adds it, and fails once it is in a migration.
export const COLUMNS_WAITING_FOR_DRAFT = [
  { file: "supabase/functions/run-website-maintenance/index.ts", column: "clients.house_account", draft: "57_house_site.sql" },
];
