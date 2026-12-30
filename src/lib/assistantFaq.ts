// The prepared answers the portal shows. The list itself is shared with the AI helper: supabase/functions/_shared/help-answers.ts. When a page changes, change its answer there.
import { helpAnswers, type AssistantLink, type FaqEntry } from "../../supabase/functions/_shared/help-answers.ts";
import { portalHelpAiOn } from "./portalHelpConfig.ts";
import { staffLoginsOn } from "./staffConfig.ts";
export type { AssistantLink, FaqEntry };

export const faq: FaqEntry[] = helpAnswers({ staff: staffLoginsOn, ai: portalHelpAiOn });
