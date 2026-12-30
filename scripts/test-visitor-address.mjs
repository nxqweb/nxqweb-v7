// Offline checks for supabase/functions/_shared/visitor-address.mjs (audit 1 bot protection, 2026-12-21): which address a public request
// came from, for the per-visitor limits of the contact form and the site Q&A assistant. No network.
import assert from "node:assert/strict";
import fs from "node:fs";
import { trustedVisitorAddress, visitorAddress, visitorFingerprintSource } from "../supabase/functions/_shared/visitor-address.mjs";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
const h = (o) => ({ get: (k) => (k in o ? o[k] : null) });

ok("the Cloudflare address is trusted and used alone (a changed user agent does not make a new visitor)", () => {
  assert.equal(trustedVisitorAddress(h({ "cf-connecting-ip": " 203.0.113.5 " })), "203.0.113.5");
  const a = visitorFingerprintSource("s", h({ "cf-connecting-ip": "203.0.113.5", "user-agent": "A", "x-forwarded-for": "1.1.1.1" }));
  const b = visitorFingerprintSource("s", h({ "cf-connecting-ip": "203.0.113.5", "user-agent": "B", "x-forwarded-for": "9.9.9.9" }));
  assert.equal(a, b); assert.equal(a, "s|ip|203.0.113.5");
});
ok("IPv6 works and junk in the Cloudflare header is ignored", () => {
  assert.equal(trustedVisitorAddress(h({ "cf-connecting-ip": "2001:DB8::1" })), "2001:db8::1");
  for (const v of ["<script>", "", "zz.yy", "1".repeat(70)]) assert.equal(trustedVisitorAddress(h({ "cf-connecting-ip": v })), "", v);
});
ok("without a trusted address nothing changes: the old first-entry plus user agent source", () => {
  assert.equal(visitorFingerprintSource("s", h({ "x-forwarded-for": "198.51.100.1, 10.0.0.1", "user-agent": "UA" })), "s|198.51.100.1|UA");
  assert.equal(visitorFingerprintSource("s", h({})), "s||unknown");
  assert.equal(visitorAddress(h({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" })), "198.51.100.1");
});
ok("both public functions use the shared helper instead of reading x-forwarded-for themselves", () => {
  const lead = fs.readFileSync("supabase/functions/ingest-business-lead/index.ts", "utf8");
  const qa = fs.readFileSync("supabase/functions/answer-site-question/index.ts", "utf8");
  for (const src of [lead, qa]) { assert.match(src, /visitorFingerprintSource\(secret\("NXQ_LEAD_FINGERPRINT_SALT"\), ?req\.headers\)/); assert.doesNotMatch(src, /headers\.get\("x-forwarded-for"\)/); }
  assert.match(lead, /const forwarded=visitorAddress\(req\.headers\);/);
});
ok("migration 323 trusts only the Cloudflare address in the database too", () => {
  const sql = fs.readFileSync("supabase/migrations/323_public_form_visitor_limits.sql", "utf8").replace(/^--.*$/gm, "");
  assert.match(sql, /nxq_request_header\('cf-connecting-ip'\)/); assert.doesNotMatch(sql, /x-forwarded-for/);
});
ok("the contact form counts the visitor before the form's total, and refuses a missing bot check before it reserves any allowance", () => {
  const lead = fs.readFileSync("supabase/functions/ingest-business-lead/index.ts", "utf8");
  const [visitor, total, missing, allowance] = ['"lead_fingerprint_hourly"', '"lead_total_hourly"', '"challenge_missing"', '"nxq_authorize_paid_capability"'].map((text) => lead.indexOf(text));
  assert.ok(visitor > 0 && total > visitor, "visitor first"); assert.ok(missing > 0 && allowance > missing, "missing check first");
});
console.log(`\nAll ${n} visitor address checks passed.`);
