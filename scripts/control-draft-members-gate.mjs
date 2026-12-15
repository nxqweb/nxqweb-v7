// CONTROL RUN for docs/drafts/migrations/27_members_product_gate.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 27 at a time, runs the full-schema test, and demands that draft 27's own test goes red. The file is always restored afterwards. NEVER interrupt it (it edits the file it tests).
// After promotion (draft 27 becomes a real migration) point `file` and `testOk` at the migration and its regression test, like scripts/control-client-products.mjs.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "docs/drafts/migrations/27_members_product_gate.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose: the backfill (the local database has no member tiers when the draft applies, so only the staging read-back can check it).
const mutants = [
  ["the owner helper ignores the product", `  if not public.client_has_product(client_uuid, 'membership') then raise exception 'Membership is not available for your account right now. Please contact us.'; end if;\n`, ``],
  ["the owner helper checks the wrong product", `client_has_product(client_uuid, 'membership') then raise exception`, `client_has_product(client_uuid, 'booking') then raise exception`],
  ["the owner helper refuses everyone", `if not public.client_has_product(client_uuid, 'membership') then raise exception 'Membership`, `if true then raise exception 'Membership`],
  ["the gate runs after the store lookup (wrong message order for a client without a store)", `  if not public.client_has_product(client_uuid, 'membership') then raise exception 'Membership is not available for your account right now. Please contact us.'; end if;\n  select s.id into store_uuid`, `  select s.id into store_uuid`],
  ["the refusal sentence changes", `Membership is not available for your account right now. Please contact us.`, `Sorry.`],
  ["the shopper side ignores the product", `where s.id = ctx.shopper_storefront and public.client_has_product(s.client_id, 'membership')`, `where s.id = ctx.shopper_storefront`],
  ["the shopper side reveals the member row", `    return jsonb_build_object('is_member', false);\n  end if;\n  select mem.status`, `    return jsonb_build_object('is_member', false, 'tier', 'x');\n  end if;\n  select mem.status`],
  ["the shopper side checks the wrong product", `public.client_has_product(s.client_id, 'membership')`, `public.client_has_product(s.client_id, 'commerce')`],
  ["a paused product stays usable (helper)", `if not public.client_has_product(client_uuid, 'membership') then raise exception`, `if not exists (select 1 from public.client_products p where p.client_id = client_uuid and p.product_family_slug = 'membership' and p.status <> 'cancelled') then raise exception`],
  ["a cancelled product stays usable (helper)", `if not public.client_has_product(client_uuid, 'membership') then raise exception`, `if not exists (select 1 from public.client_products p where p.client_id = client_uuid and p.product_family_slug = 'membership' and p.status <> 'paused') then raise exception`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS draft 27_members_product_gate\.sql passes its sidecar test/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched draft: its test is green" : "FAIL  untouched draft: its test is not green");
  if (!testOk(baseOut)) bad += 1;
  const only = process.argv.slice(2);
  for (const [name, from, to] of mutants.filter(([n]) => !only.length || only.some((o) => n.includes(o)))) {
    const count = original.split(from).length - 1;
    if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); continue; }
    fs.writeFileSync(file, original.replace(from, () => to));
    const res = runAll();
    const out = `${res.stdout}${res.stderr}`;
    if (testOk(out)) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
  }
} finally {
  fs.writeFileSync(file, original);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${process.argv.length > 2 ? "selected" : mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
