// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
// The Receptionist tab is different: its whole gateway stays null (src/lib/receptionistConfig.ts) until draft 60 is applied, so none of its calls can run before that.
// Example: "src/lib/someFile.ts": ["some_function"], // draft 12
export const WAITING_FOR_DRAFT = {
  "src/components/OwnerClientDomains.tsx": ["owner_set_client_domain_stopped"], // draft 53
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
};
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);
