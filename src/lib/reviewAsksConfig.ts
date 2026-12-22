// The ONE switch for the "Who to ask" list on the Reviews page. It is OFF (null) because its database functions only exist in draft 43 (docs/drafts/migrations).
// While it is null nothing is read and the Reviews page looks exactly as before. After draft 43 is a real, applied migration, docs/drafts/patches/43_review_asks.patch turns it on.
import type { ReviewAsksApi } from "./reviewAsks";

export const reviewAsksApi: ReviewAsksApi | null = null;
