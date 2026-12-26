// What a client told us about their business, for the AI designer. The planner (prepare-build-plan) has its own copy of these rules; scripts/test-ai-designer.mjs runs both on the same texts so a service always has the same name in both.
// Sources: the intake row, the client row, and the setup report kept in the client's notes.
import { realAnswer, realLines } from "./blank-answers.mjs";
import { cleanServices } from "./plan-input.mjs";

const clean = (value) => (typeof value === "string" ? value.trim() : "");

export function listFromText(value) {
  return clean(value)
    .split(/\n|,|;|\u2022|\|/g)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 24);
}

export function parseSignedSetupReport(value) {
  const notes = clean(value);
  const fields = new Map();
  if (!notes.includes("NXQ WEB WEBSITE SETUP REPORT")) return fields;

  const reportOnly = notes.split("NXQ MORE INFO REQUEST")[0] || notes;
  let activeLabel = "";
  let activeValue = [];
  const save = () => {
    if (!activeLabel) return;
    const normalized = activeValue.join("\n").trim().replace(/^Not provided$/i, "");
    fields.set(activeLabel, normalized);
  };

  for (const rawLine of reportOnly.split("\n")) {
    const line = rawLine.trim();
    if (!line || line === "NXQ WEB WEBSITE SETUP REPORT") continue;
    if (line.endsWith(":")) {
      save();
      activeLabel = line.replace(/:$/, "").trim();
      activeValue = [];
      continue;
    }
    const inline = line.match(/^([^:]+):\s*(.*)$/);
    if (inline) {
      save();
      activeLabel = inline[1].trim();
      activeValue = [inline[2].trim()];
      continue;
    }
    if (activeLabel) activeValue.push(line);
  }
  save();
  return fields;
}

export function setupField(fields, label) {
  return fields.get(label)?.trim() || "";
}

export function readBusiness(client, intake) {
  const setupFields = parseSignedSetupReport(client?.notes);
  const legacyServices = cleanServices(listFromText(intake?.services));
  return {
    setupFields,
    businessName: clean(client?.business_name) || clean(intake?.business_name),
    businessType: clean(intake?.business_type) || clean(client?.business_type),
    services: legacyServices.length > 0 ? legacyServices : cleanServices(listFromText(setupField(setupFields, "Services / products"))),
    goals: realLines(intake?.goals) || setupField(setupFields, "Brand difference / positioning"),
    serviceArea: realAnswer(intake?.service_area) || realAnswer(client?.service_area),
  };
}
