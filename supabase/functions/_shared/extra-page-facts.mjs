// Reads what the pages for services, towns and locations are made of (extra-pages.mjs): the client's saved words and their open locations. Used by the two functions that write those pages.
// The table of saved words comes with draft 75. Before it exists the words from the setup form count, so a missing table is no error; anything else stops the job, because a page must not vanish over a failed read.
const missing = (error) => ["42P01", "PGRST205"].includes(String(error?.code ?? ""));

export async function readExtraPageFacts(admin, clientId) {
  const [words, locations, services] = await Promise.all([
    admin.from("client_page_words").select("kind,name,words").eq("client_id", clientId).order("created_at"),
    admin.from("client_locations").select("*").eq("client_id", clientId).eq("status", "active").order("created_at"),
    admin.from("client_location_services").select("location_id,service_name,summary").eq("client_id", clientId).eq("active", true).order("service_name"),
  ]);
  for (const [what, result] of [["The words for service and town pages", words], ["The locations", locations], ["The services per location", services]]) {
    if (result.error && !(result === words && missing(result.error))) throw new Error(`${what} could not be read: ${result.error.message}`);
  }
  return { canSave: !words.error, saved: words.data || [], locations: locations.data || [], locationServices: services.data || [] };
}
