// The ONE switch for the business details on /client/google. It is OFF (null) because its database functions only exist in draft 44 (docs/drafts/migrations).
// While it is null the page says it is not open yet, nothing is read and no link to it is shown. docs/drafts/patches/44_business_facts.patch turns it on.
import type { BusinessFactsApi } from "./businessFacts";

export const businessFactsApi: BusinessFactsApi | null = null;
