// The business details a client confirmed once (table client_business_facts, draft 44) turned into what the website builder writes: business.local for local-seo.mjs and the phone number.
// Pure function: no network, no environment. Returns {} when nothing was confirmed, so a site without confirmed details is built exactly as before.
import { cleanHours, httpsUrl } from "./local-seo.mjs";

const text = (value) => (typeof value === "string" ? value.trim() : "");

export function businessFactsForSite(row) {
  if (!row || typeof row !== "object" || !text(row.name)) return {};
  const local = {
    website: httpsUrl(row.website),
    customersVisit: row.customers_visit === true,
    byAppointment: row.by_appointment === true,
    // A business that travels to its customers never gets its street address into the website files, not even hidden.
    address: { ...(row.customers_visit === true ? { line: text(row.address_line), postal: text(row.postal) } : {}), city: text(row.city), region: text(row.region), country: text(row.country) || "US" },
    hours: cleanHours(row.hours),
  };
  return { local, ...(text(row.phone) ? { phone: text(row.phone) } : {}), ...(text(row.service_area) ? { serviceArea: text(row.service_area) } : {}) };
}
