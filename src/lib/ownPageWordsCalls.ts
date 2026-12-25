// The database calls behind "Your words for Google" and the page of one location (draft 75). A missing database function means "not open yet": loading gives null and the screens stay hidden.
import { friendly, locationPagesFromRow, pageWordsFromRow, record, words, type LocationPage, type PageWords, type PageWordsChange } from "./ownPageWords";
import { supabase } from "./supabaseClient";

export async function loadPageWords(): Promise<PageWords | null> {
  const result = await supabase?.rpc("get_my_page_words");
  return result && !result.error ? pageWordsFromRow(result.data) : null;
}
// Stops at the first one that is refused, so its reason is never hidden behind a later success.
export async function savePageWords(changes: PageWordsChange[]): Promise<{ problem: string; saved: number; live: boolean; updateAt: string | null; now: PageWords | null }> {
  let last: Record<string, unknown> = {};
  let saved = 0;
  for (const change of changes) {
    const result = await supabase?.rpc("save_my_page_words", { page_kind: change.kind, page_name: change.name, page_words: change.words });
    if (!result || result.error) return { problem: `${change.name}: ${friendly(result?.error?.message)}`, saved, live: last.live === true, updateAt: null, now: saved ? pageWordsFromRow(last) : null };
    last = record(result.data);
    saved += 1;
  }
  return { problem: "", saved, live: last.live === true, updateAt: words(last.update_at) || null, now: saved ? pageWordsFromRow(last) : null };
}

export async function loadLocationPages() {
  const result = await supabase?.rpc("get_my_location_pages");
  return result && !result.error ? locationPagesFromRow(result.data) : null;
}
export async function saveLocationPage(location: LocationPage) {
  const page = location.structured_data.page;
  const result = await supabase?.rpc("save_my_location_page", { target_location_id: location.id, details: { words: page.words, phone: location.phone, address_line: location.address_line1, customers_visit: page.customers_visit, by_appointment: page.by_appointment, hours: page.hours } });
  return !result || result.error ? { problem: friendly(result?.error?.message), next: null } : { problem: "", next: locationPagesFromRow(result.data) };
}
