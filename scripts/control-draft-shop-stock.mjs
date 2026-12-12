// CONTROL RUN for scripts/sql/local-full-schema/regression/307_shop_locations_and_stock.test.sql (2026-12-10). Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in draft 20 at a time, runs the full-schema test, and demands that draft 20's own test goes red. The file is always restored afterwards.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/307_shop_locations_and_stock.sql";
const original = fs.readFileSync(file, "utf8");
const mutants = [
  ["a reservation can exceed what is available", `  if p_qty > stock.quantity - stock.reserved_quantity then raise exception 'Not enough stock to reserve.'; end if;\n`, ``],
  ["the same reserve key applies twice", `  if found then return jsonb_build_object('reserved_after', prior.reserved_after, 'repeated', true); end if;\n  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;\n  if not found then raise exception 'Not enough stock to reserve.'; end if;`, `  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;\n  if not found then raise exception 'Not enough stock to reserve.'; end if;`],
  ["a release can exceed what is reserved", `if not found or p_qty > stock.reserved_quantity then raise exception 'Cannot release more than is reserved.'; end if;`, `if not found then raise exception 'Cannot release more than is reserved.'; end if;`],
  ["on-hand stock can be lowered below what is reserved", `  if after_qty < stock.reserved_quantity then raise exception 'Stock cannot go below what is already reserved.'; end if;\n`, ``],
  ["a client can reserve stock", `grant execute on function public.commerce_location_reserve_stock(uuid, uuid, integer, uuid, text) to service_role;`, `grant execute on function public.commerce_location_reserve_stock(uuid, uuid, integer, uuid, text) to service_role, authenticated;`],
  ["a fully reserved item still shows in stock", `when s.quantity is null or s.quantity - s.reserved_quantity <= 0 then 'out'`, `when s.quantity is null or s.quantity <= 0 then 'out'`],
  ["stock can go below zero", `  if after_qty < 0 then raise exception 'Stock cannot go below zero.'; end if;\n`, ``],
  ["the same key applies twice", `where client_id = me and idempotency_key = p_key;`, `where false;`],
  ["any client can use any location", `where id = p_location_id and client_id = me and is_active;`, `where id = p_location_id and is_active;`],
  ["any client can use any product", `where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;\n  if p_key is not null then`, `where v.id = p_variant_id) then raise exception 'That product was not found.'; end if;\n  if p_key is not null then`],
  ["received stock can remove", `  if p_reason = 'received' and p_delta < 0 then raise exception 'Received stock must add.'; end if;\n`, ``],
  ["theft and damage can add", `  if p_reason in ('damaged','theft') and p_delta > 0 then raise exception 'Damaged or stolen stock must remove.'; end if;\n`, ``],
  ["a client can use the reserved sale reason", `p_reason not in ('received','count','damaged','theft','correction')`, `p_reason not in ('received','count','damaged','theft','correction','sale','return')`],
  ["shoppers see the private storage label", `         sp.public_label\n`, `         sp.public_label || ' ' || coalesce(sp.private_label, '')\n`],
  ["a store that is not live shows availability", `f.store_slug = p_store_slug and f.status = 'active'`, `f.store_slug = p_store_slug`],
  ["clients can write the tables directly", `grant select on public.commerce_locations, public.commerce_spots, public.commerce_location_stock, public.commerce_location_stock_movements to authenticated;`, `grant select, insert, update, delete on public.commerce_locations, public.commerce_spots, public.commerce_location_stock, public.commerce_location_stock_movements to authenticated;`],
  ["every client can read every client's stock", `create policy commerce_location_stock_own_or_owner_read on public.commerce_location_stock for select to authenticated using (client_id = public.current_client_id() or public.is_nxq_owner());`, `create policy commerce_location_stock_own_or_owner_read on public.commerce_location_stock for select to authenticated using (true);`],
  ["anon can adjust stock", `grant execute on function public.commerce_location_adjust_stock(uuid, uuid, integer, text, text, text) to authenticated;`, `grant execute on function public.commerce_location_adjust_stock(uuid, uuid, integer, text, text, text) to authenticated, anon;`],
  ["a matching count is logged as a change", `  if p_counted = current_qty then return jsonb_build_object('quantity_after', current_qty, 'repeated', false, 'changed', false); end if;\n`, ``],
  ["the low-stock list shows other clients", `where s.client_id = public.current_client_id() and s.low_threshold > 0`, `where s.low_threshold > 0`],
  ["anon can read the low-stock list", `grant execute on function public.commerce_location_low_stock() to authenticated;`, `grant execute on function public.commerce_location_low_stock() to authenticated, anon;`],
  ["a sale can use stock that was never reserved", `if not found or p_qty > stock.reserved_quantity then raise exception 'Cannot sell more than is reserved.'; end if;`, `if not found then raise exception 'Cannot sell more than is reserved.'; end if;`],
  ["the same sale key applies twice", `  if found then return jsonb_build_object('quantity_after', prior.quantity_after, 'reserved_after', prior.reserved_after, 'repeated', true); end if;\n`, ``],
  ["a sale does not lower on-hand stock", `set quantity = quantity - p_qty, reserved_quantity = reserved_quantity - p_qty,`, `set reserved_quantity = reserved_quantity - p_qty,`],
  ["a sale does not use up the reservation", `set quantity = quantity - p_qty, reserved_quantity = reserved_quantity - p_qty,`, `set quantity = quantity - p_qty,`],
  ["a return can exceed what the order sold", `  if p_qty > sold_open then raise exception 'Cannot return more than was sold for that order.'; end if;\n`, ``],
  ["a return counts other orders' sales", `where location_id = p_location_id and variant_id = p_variant_id and order_id = p_order_id;`, `where location_id = p_location_id and variant_id = p_variant_id;`],
  ["a return with no order is accepted", `  if p_order_id is null then raise exception 'A return must name the order it came from.'; end if;\n`, ``],
  ["the same return key applies twice", `  if found then return jsonb_build_object('quantity_after', prior.quantity_after, 'repeated', true); end if;\n  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;\n  if not found then raise exception 'Cannot return`, `  select * into stock from public.commerce_location_stock where location_id = p_location_id and variant_id = p_variant_id for update;\n  if not found then raise exception 'Cannot return`],
  ["a return does not add the item back", `update public.commerce_location_stock set quantity = quantity + p_qty, updated_at = now() where id = stock.id;`, `update public.commerce_location_stock set quantity = quantity, updated_at = now() where id = stock.id;`],
  ["a client can sell stock", `grant execute on function public.commerce_location_consume_stock(uuid, uuid, integer, uuid, text) to service_role;`, `grant execute on function public.commerce_location_consume_stock(uuid, uuid, integer, uuid, text) to service_role, authenticated;`],
  ["anon can return stock", `grant execute on function public.commerce_location_return_stock(uuid, uuid, integer, uuid, text) to service_role;`, `grant execute on function public.commerce_location_return_stock(uuid, uuid, integer, uuid, text) to service_role, anon;`],
  ["a transfer can move units reserved for orders", `if src.id is null or p_qty > src.quantity - src.reserved_quantity then raise exception 'Not enough free stock to move.'; end if;`, `if src.id is null or p_qty > src.quantity then raise exception 'Not enough free stock to move.'; end if;`],
  ["a transfer does not take from the source", `update public.commerce_location_stock set quantity = quantity - p_qty, updated_at = now() where id = src.id;\n  update public.commerce_location_stock set quantity = quantity + p_qty`, `update public.commerce_location_stock set quantity = quantity, updated_at = now() where id = src.id;\n  update public.commerce_location_stock set quantity = quantity + p_qty`],
  ["a transfer does not add to the destination", `update public.commerce_location_stock set quantity = quantity + p_qty, updated_at = now() where id = dst.id;`, `update public.commerce_location_stock set quantity = quantity, updated_at = now() where id = dst.id;`],
  ["the same transfer key applies twice", `  select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key || ':out';\n  if found then`, `  select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key || ':out';\n  if false then`],
  ["a transfer can start from another business's location", `where id = p_from_location_id and client_id = me and is_active;`, `where id = p_from_location_id and is_active;`],
  ["a transfer can go to another business's location", `where id = p_to_location_id and client_id = me and is_active;`, `where id = p_to_location_id and is_active;`],
  ["a transfer can go to an inactive location", `where id = p_to_location_id and client_id = me and is_active;`, `where id = p_to_location_id and client_id = me;`],
  ["a transfer to the same place is accepted", `  if p_from_location_id = p_to_location_id then raise exception 'Choose two different locations.'; end if;\n`, ``],
  ["another business's product can be moved", `if not exists (select 1 from public.commerce_product_variants v where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;\n  select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key || ':out';`, `select * into prior from public.commerce_location_stock_movements where client_id = me and idempotency_key = p_key || ':out';`],
  ["a transfer without a key is accepted", `if p_key is null or length(p_key) not between 8 and 100 then`, `if length(coalesce(p_key, 'transfer-default')) not between 8 and 100 then`],
  ["both transfer log rows say transfer_out", `values (me, p_to_location_id, p_variant_id, p_qty, dst.quantity + p_qty, dst.reserved_quantity, 'transfer_in',`, `values (me, p_to_location_id, p_variant_id, p_qty, dst.quantity + p_qty, dst.reserved_quantity, 'transfer_out',`],
  ["anon can transfer stock", `grant execute on function public.commerce_location_transfer_stock(uuid, uuid, uuid, integer, text, text) to authenticated;`, `grant execute on function public.commerce_location_transfer_stock(uuid, uuid, uuid, integer, text, text) to anon, authenticated;`],
  ["a client can use a transfer reason in a plain adjustment", `p_reason not in ('received','count','damaged','theft','correction')`, `p_reason not in ('received','count','damaged','theft','correction','transfer_in')`],
  ["an owner can return another business's order", `select * into ord from public.commerce_orders where id = p_order_id and client_id = me;`, `select * into ord from public.commerce_orders where id = p_order_id;`],
  ["an owner can use another business's location for a return", `select * into loc from public.commerce_locations where id = p_location_id and client_id = me;`, `select * into loc from public.commerce_locations where id = p_location_id;`],
  ["an order that is not delivered can be returned to stock", `  if ord.fulfillment_stage not in ('delivered', 'refunded') then raise exception 'Only a delivered or refunded order can be returned to stock.'; end if;\n`, ``],
  ["an owner return without a key is accepted", `if p_key is null or length(p_key) not between 8 and 120 then raise exception 'A key of 8 to 120 characters is required.'; end if;`, `if length(coalesce(p_key, 'owner-default-key')) not between 8 and 120 then raise exception 'A key of 8 to 120 characters is required.'; end if;`],
  ["anon can return to stock", `grant execute on function public.commerce_owner_return_to_stock(uuid, uuid, uuid, integer, text, text) to authenticated;`, `grant execute on function public.commerce_owner_return_to_stock(uuid, uuid, uuid, integer, text, text) to anon, authenticated;`],
  ["a client can call the internal return function directly", `revoke all on function public.commerce_location_return_stock_core(uuid, uuid, integer, uuid, text, text) from public, anon, authenticated;`, `revoke all on function public.commerce_location_return_stock_core(uuid, uuid, integer, uuid, text, text) from public, anon, authenticated;\ngrant execute on function public.commerce_location_return_stock_core(uuid, uuid, integer, uuid, text, text) to authenticated;`],
  ["the owner's return note is lost", `'return', p_order_id, p_key, p_note);`, `'return', p_order_id, p_key, null);`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const draftOk = (out) => /PASS regression 307_shop_locations_and_stock\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(draftOk(baseOut) ? "PASS  untouched draft: its test is green" : "FAIL  untouched draft: its test is not green");
  if (!draftOk(baseOut)) bad += 1;
  for (const [name, from, to] of mutants) {
    const count = original.split(from).length - 1;
    if (count !== 1) { bad += 1; console.log(`FAIL  mutant cannot be built (text found ${count} times): ${name}`); continue; }
    fs.writeFileSync(file, original.replace(from, () => to));
    const res = runAll();
    const out = `${res.stdout}${res.stderr}`;
    if (draftOk(out)) { bad += 1; console.log(`FAIL  test stayed green when: ${name}`); } else console.log(`PASS  test went red when: ${name}`);
  }
} finally {
  fs.writeFileSync(file, original);
}
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
