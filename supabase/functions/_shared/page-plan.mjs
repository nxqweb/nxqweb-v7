// Which page names the build plan suggests for a Business client, and how the list is cut to a plan's page limit (audit finding F2, docs/TIER_PROMISE_AUDIT_2026-12.md).
// Pure functions: no network, no environment, no logging. prepare-build-plan uses these through the parked patch docs/drafts/function-patches/prepare-build-plan.page-order.patch;
// nothing calls this file yet.
//
// The bug this fixes: the planner could suggest 6 names (Home, About, Services, Reviews, Service Areas, Contact) and then cut the list from the END, so a plan with a 5-page limit
// lost "Contact", the one page every site must have. The cut now removes the least important names first and ALWAYS keeps Home and Contact.

// The suggestion itself is unchanged from the planner's own copy (a test runs both on many inputs and demands the same answer).
export function suggestedPages(services, businessType) {
  const pages = ["Home", "About", "Services", "Contact"];
  if (services.length >= 4) pages.splice(3, 0, "Service Areas");
  if (/roof|tree|hvac|plumb|electric|contract|detail|auto|landscap|clean/i.test(businessType)) pages.splice(3, 0, "Reviews");
  return [...new Set(pages)];
}

// Least important first. Home and Contact are never in this list.
export const DROP_ORDER = Object.freeze(["Reviews", "Service Areas", "About", "Services"]);
export const ALWAYS_KEEP = Object.freeze(["Home", "Contact"]);

// Cuts a list of page names to at most `limit`, keeping the original order. Home first and Contact next are the last to go, and only when the limit is below 2 or so.
// Never changes the list it is given. A limit that is not a whole number of at least 1 leaves the list as it is (the planner validates the limit before it gets here).
export function limitPages(pages, limit) {
  const list = [...new Set((Array.isArray(pages) ? pages : []).filter((name) => typeof name === "string" && name.length > 0))];
  if (!Number.isSafeInteger(limit) || limit < 1 || list.length <= limit) return list;
  let kept = list;
  for (const name of DROP_ORDER) {
    if (kept.length <= limit) break;
    kept = kept.filter((page) => page !== name);
  }
  if (kept.length > limit) {
    // Only Home, Contact and names we do not know are left. Keep Home, then Contact, then the others in their order, up to the limit.
    const wanted = [...ALWAYS_KEEP.filter((name) => kept.includes(name)), ...kept.filter((name) => !ALWAYS_KEEP.includes(name))].slice(0, limit);
    kept = kept.filter((page) => wanted.includes(page));
  }
  return kept;
}
