// CONTROL RUN for scripts/sql/local-full-schema/regression/312_client_products_and_booking_gate.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in migration 312 at a time, runs the full-schema test, and demands that migration 312's own test goes red. The file is always restored afterwards. NEVER interrupt it (it edits the file it tests).
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/312_client_products_and_booking_gate.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose: the backfill (the local database has no clients or booking pages when the draft applies, so only the staging
// read-back can check it); the "Client not found." check in the owner function (the foreign key refuses the row anyway); the index (speed only);
// and the table grant to service_role (the test runs as the database owner, so it cannot see that grant missing).
const mutants = [
  ["Booking stays usable while paused", `and cp.product_family_slug = family_slug and cp.status = 'active'`, `and cp.product_family_slug = family_slug`],
  ["the public side ignores the product", `      and c.paused_at is null and c.cancelled_at is null\n  ) and public.client_has_product(client_uuid, 'booking')\n$$;`, `      and c.paused_at is null and c.cancelled_at is null\n  )\n$$;`],
  ["the public side ignores a paused account", `      and c.paused_at is null and c.cancelled_at is null\n  ) and public.client_has_product`, `      and c.cancelled_at is null\n  ) and public.client_has_product`],
  ["the public side ignores an unapproved account", `    where c.id = client_uuid and c.status::text in ('approved', 'active', 'overdue')`, `    where c.id = client_uuid`],
  ["the owner side ignores the product", `  if not public.client_has_product(client_uuid, 'booking') then raise exception 'Booking is not available`, `  if false then raise exception 'Booking is not available`],
  ["the setup read errors instead of saying not available", `  if not public.client_has_product(client_uuid, 'booking') then return jsonb_build_object('has_workspace', false, 'available', false); end if;\n`, ``],
  ["the setup read says not available after the owner adds Booking", `return jsonb_build_object('has_workspace', false, 'available', true)`, `return jsonb_build_object('has_workspace', false, 'available', false)`],
  ["the setup read leaves out available", `return public.nxq_booking_setup_json(workspace.id) || jsonb_build_object('available', true);`, `return public.nxq_booking_setup_json(workspace.id);`],
  ["the plan mirror overwrites rows the owner manages", `        set tier_key = excluded.tier_key, status = 'active', updated_at = now()\n        where public.client_products.source = 'plan';`, `        set tier_key = excluded.tier_key, status = 'active', updated_at = now();`],
  ["a tier change is not mirrored", `        set tier_key = excluded.tier_key, status = 'active', updated_at = now()\n        where public.client_products.source`, `        set status = 'active', updated_at = now()\n        where public.client_products.source`],
  ["a plan change keeps the old main product", `if tg_op = 'UPDATE' and old.product_family_id is not null and old.product_family_id is distinct from new.product_family_id then`, `if false then`],
  ["a plan change cancels rows the owner manages", `where client_id = new.id and product_family_slug = old_slug and source = 'plan' and status <> 'cancelled';`, `where client_id = new.id and product_family_slug = old_slug and status <> 'cancelled';`],
  ["the mirror only runs on sign-up", `after insert or update of product_family_id, product_tier_id on public.clients`, `after insert on public.clients`],
  ["the mirror does not run on sign-up", `after insert or update of product_family_id, product_tier_id on public.clients`, `after update of product_family_id, product_tier_id on public.clients`],
  ["the product list shows other clients' products", `    where cp.client_id = client_uuid and cp.status <> 'cancelled'`, `    where cp.status <> 'cancelled'`],
  ["the product list shows cancelled products", `    where cp.client_id = client_uuid and cp.status <> 'cancelled'`, `    where cp.client_id = client_uuid`],
  ["usable ignores the product status", `'usable', cp.status = 'active' and c.status`, `'usable', c.status`],
  ["usable ignores a paused account", `and c.paused_at is null and c.cancelled_at is null\n    ) order by`, `and c.cancelled_at is null\n    ) order by`],
  ["visitors can call the product list", `revoke all on function public.list_my_products() from public, anon;\ngrant execute on function public.list_my_products() to authenticated;`, `revoke all on function public.list_my_products() from public, anon;\ngrant execute on function public.list_my_products() to anon, authenticated;`],
  ["a client can add a product to themselves", `  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;\n  if not exists (select 1 from public.clients where id = target_client_id)`, `  if not exists (select 1 from public.clients where id = target_client_id)`],
  ["a client can read another client's products", `  if not public.is_nxq_owner() then raise exception 'Owner access required.'; end if;\n  return coalesce((`, `  return coalesce((`],
  ["visitors can call the owner functions", `grant execute on function public.owner_list_client_products(uuid) to authenticated;`, `grant execute on function public.owner_list_client_products(uuid) to anon, authenticated;`],
  ["a made-up product is accepted", `  if not exists (select 1 from public.product_families where slug = family_slug) then raise exception 'Unknown product.'; end if;\n`, ``],
  ["a made-up tier is accepted", `  if tier_value not in ('starter', 'growth', 'intelligence', 'enterprise') then raise exception 'Unknown tier.'; end if;\n`, ``],
  ["markup in the note is accepted", `  if note_value is not null and (length(note_value) > 300 or note_value ~ '[<>]') then raise exception`, `  if false then raise exception`],
  ["the owner add is not marked as the owner's", `set tier_key = excluded.tier_key, status = excluded.status, source = 'owner', note`, `set tier_key = excluded.tier_key, status = excluded.status, note`],
  ["signed-in users can probe any client's products", `revoke all on function public.client_has_product(uuid, text) from public, anon, authenticated;\ngrant execute on function public.client_has_product(uuid, text) to service_role;`, `grant execute on function public.client_has_product(uuid, text) to authenticated, service_role;`],
  ["the table is readable by signed-in users", `revoke all on table public.client_products from public, anon, authenticated;`, `grant select on table public.client_products to authenticated;`],
  ["row level security is off", `alter table public.client_products enable row level security;\n`, ``],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS regression 312_client_products_and_booking_gate\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched draft: its test is green" : "FAIL  untouched draft: its test is not green");
  if (!testOk(baseOut)) bad += 1;
  // Optional filter: node scripts/control-client-products.mjs "part of a mutant name" ... runs only the matching mutants (the full run is the proof).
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
