// How a multi-word answer is written into the website setup report. The database copies the report into the client's intake record with a SINGLE-LINE reader
// (extract_setup_report_value, migration 103): it only finds "Label: value" on one line. The form used to write the style answer as "Style direction:" followed by the text on
// the NEXT line, so the intake record never got a style and the portal kept asking for `desired_style` (found in the 2026-10-25 live tier test). The portal, the build planner
// and the owner card all read the inline form too (they already do for "Business phone: ..."). An empty answer keeps the two-line "Not provided" form on purpose: the database
// only turns "Not provided" into "missing" for the phone, so an inline "Not provided" would hide a genuinely missing style.
export function inlineReportLines(label: string, value: string): string[] {
  const flat = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!flat || /^not provided$/i.test(flat)) return [`${label}:`, "Not provided"];
  return [`${label}: ${flat}`];
}

// Every other "Label: value" answer, on one line: a typed line break becomes a comma, so "one city per line" keeps every city and "one day per line" keeps every day.
export function lineAnswer(value: string): string {
  return String(value ?? "").split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean)
    .reduce((all, line) => (all ? `${all}${/[.,;:!?]$/.test(all) ? " " : ", "}${line}` : line), "");
}

// Answers that keep their own lines (services, pages, what makes you different). The database reads a section up to its first EMPTY line, so empty lines are taken out.
export function blockAnswer(value: string): string {
  return String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n");
}

export const ONLINE_LOCATION_TYPE = "National / online";
export const NO_SERVICE_AREA = "Not provided";
// Where the business works. A national or online business has no town to type; everyone else is asked for one, so this never has to guess.
export function serviceAreaAnswer(locations: string, locationType: string): string {
  return lineAnswer(locations) || (locationType === ONLINE_LOCATION_TYPE ? "the whole country" : "");
}
