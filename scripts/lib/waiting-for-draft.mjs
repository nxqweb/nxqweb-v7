// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
  "src/components/PlanPayCard.tsx": ["current_client_payment_options"], // draft 55
  "src/components/PaymentReceipts.tsx": ["current_client_payment_receipts"], // draft 55
  "src/components/OwnerPlanPaymentSettings.tsx": ["owner_plan_payment_settings"], // draft 55
  "src/components/OwnerFirstPayment.tsx": ["owner_set_payment_tax"], // draft 55
  "src/components/OwnerCaughtFiles.tsx": ["owner_caught_files", "owner_retry_file_checks"], // draft 59
  "src/lib/storePhotoUpload.ts": ["current_client_register_store_photo", "list_my_store_photos", "hide_my_store_photo_notice"], // draft 59
  "supabase/functions/_shared/file-check.ts": ["finish_client_file_check", "nxq_leftover_upload_copies"], // draft 59
  "supabase/functions/check-my-upload/index.ts": ["claim_client_file_check"], // draft 59
  "supabase/functions/remove-locked-file/index.ts": ["finish_locked_file_removal"], // draft 59
};
// Draft files whose NEW tables are already read by code that refuses to run without them (scripts/test-select-columns-exist.mjs and validate-autonomy-ops-wave23-contract.mjs read them).
export const DRAFTS_WITH_TABLES_IN_USE = ["docs/drafts/migrations/59_photo_safety_gate.sql"];
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);
