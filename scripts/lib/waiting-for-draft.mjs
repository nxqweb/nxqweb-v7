// Database calls that may be in the code before their draft migration is applied, because the code works without them (a missing function just hides the card).
// scripts/validate-contract-rpc-call-arguments.mjs checks them against the draft; both checks fail once an entry is no longer needed.
export const WAITING_FOR_DRAFT = {
  "src/lib/missingBuildAnswers.ts": ["get_my_missing_build_answers", "save_my_missing_build_answers", "owner_clients_missing_build_answers"], // draft 49
};
export const isWaitingForDraft = (site) => (WAITING_FOR_DRAFT[site.file.replaceAll("\\", "/")] ?? []).includes(site.name);
