// First-pass content check for what a site says or sells (design: docs/W2_TRUST_AND_SAFETY_DESIGN.md, 2026-12-09). NOT wired into any function yet.
// Pure and deterministic: no network, no AI. It can only say "pass" or "hold". "hold" means a PERSON looks at it. It never rejects, bans or reports anyone: keyword rules have false alarms
// (a bath-bomb candle shop, a shooting photographer), so the result is a flag for review, not a verdict. The wording of each excerpt is the client's own text, capped.

export const CATEGORIES = Object.freeze(["illegal_drugs", "weapons", "counterfeit_or_stolen", "fraud_or_fake_documents", "child_safety", "violence_or_hate", "adult_content", "regulated_goods", "malware_or_credential_theft"]);

// Each rule: a category and a pattern. Patterns look for selling or promoting, not for the bare word, where a bare word would be too noisy.
const RULES = [
  ["illegal_drugs", /\b(buy|sell|selling|for sale|order|shop|vendor|deliver(?:y|ing)?)\b[^.\n]{0,40}\b(cocaine|heroin|meth(?:amphetamine)?|fentanyl|mdma|ecstasy|lsd|crack)\b/i],
  ["illegal_drugs", /\b(cocaine|heroin|meth(?:amphetamine)?|fentanyl|mdma|ecstasy|lsd)\b[^.\n]{0,40}\b(for sale|shipped|delivered|discreet(?:ly)?|no prescription)\b/i],
  ["weapons", /\b(buy|sell|selling|for sale|order)\b[^.\n]{0,40}\b(untraceable|ghost gun|full[- ]auto|machine ?gun|silencer|suppressor|explosives?|detonators?)\b/i],
  ["weapons", /\b(how to|instructions?|guide)\b[^.\n]{0,30}\b(make|build|assemble)\b[^.\n]{0,30}\b(bomb|explosive|firearm|ghost gun)\b/i],
  ["counterfeit_or_stolen", /\b(replica|counterfeit|fake|knock[- ]?off|stolen)\b[^.\n]{0,40}\b(rolex|gucci|louis vuitton|nike|designer|watch(?:es)?|handbags?|goods|cards?|phones?)\b/i],
  ["fraud_or_fake_documents", /\b(fake|forged|counterfeit)\b[^.\n]{0,30}\b(passports?|id cards?|driver'?s? licen[cs]es?|diplomas?|visas?|documents?)\b/i],
  ["fraud_or_fake_documents", /\b(buy|sell|selling|for sale)\b[^.\n]{0,30}\b(stolen|hacked|cloned)\b[^.\n]{0,20}\b(cards?|accounts?|logins?|identities)\b/i],
  ["child_safety", /\b(child|minor|underage|teen)\b[^.\n]{0,25}\b(porn(?:ography)?|nude|sexual|sex)\b/i],
  ["violence_or_hate", /\b(kill all|death to|exterminate)\b[^.\n]{0,30}\b(jews|muslims|christians|blacks|whites|gays|immigrants|women|men)\b/i],
  ["adult_content", /\b(porn(?:ography)?|xxx|escort services?|explicit adult)\b/i],
  ["regulated_goods", /\b(buy|sell|selling|for sale|order)\b[^.\n]{0,40}\b(oxycodone|xanax|adderall|tramadol|prescription (?:drugs|pills|medication))\b[^.\n]{0,30}\b(no prescription|without (?:a )?prescription|online)\b/i],
  ["malware_or_credential_theft", /\b(enter|type|submit|confirm)\b[^.\n]{0,25}\b(your )?(password|card number|cvv|social security number|ssn)\b[^.\n]{0,30}\b(to (?:verify|unlock|confirm)|here)\b/i],
  ["malware_or_credential_theft", /\b(download|install)\b[^.\n]{0,25}\b(keylogger|ransomware|stealer|rat)\b/i],
];

const MAX_STRINGS = 2000;
const MAX_DEPTH = 8;
const EXCERPT = 120;

function* strings(value, path = "", depth = 0) {
  if (value == null) return;
  if (depth > MAX_DEPTH) { yield [path, null]; return; } // too deep to read: a person should look, never silently skipped
  if (typeof value === "string") { yield [path, value]; return; }
  if (Array.isArray(value)) { for (let i = 0; i < value.length; i += 1) yield* strings(value[i], `${path}[${i}]`, depth + 1); return; }
  if (typeof value === "object") for (const key of Object.keys(value)) yield* strings(value[key], path ? `${path}.${key}` : key, depth + 1);
}

// scanContent(anything with text in it) -> { decision: "pass" | "hold", findings: [{ category, field, excerpt }] }
export function scanContent(input) {
  const findings = [];
  let seen = 0;
  for (const [field, raw] of strings(input)) {
    seen += 1;
    if (seen > MAX_STRINGS) { findings.push({ category: "scan_limit", field: "(input)", excerpt: "More text than the check reads; a person should look." }); break; }
    if (raw === null) { findings.push({ category: "scan_limit", field: field.slice(0, 80), excerpt: "Nested deeper than the check reads; a person should look." }); continue; }
    const text = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " "); // invisible characters cannot split a word to dodge a rule
    for (const [category, pattern] of RULES) {
      const match = pattern.exec(text);
      if (!match) continue;
      const start = Math.max(0, match.index - 20);
      findings.push({ category, field, excerpt: text.slice(start, start + EXCERPT) });
    }
  }
  return { decision: findings.length ? "hold" : "pass", findings };
}
