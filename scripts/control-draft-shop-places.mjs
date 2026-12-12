// CONTROL RUN for scripts/sql/local-full-schema/regression/310_shop_places_setup.test.sql. Needs local Postgres 16 (run with NXQ_LOCAL_PG_OS_USER=postgres), like the full-schema test.
// It breaks ONE rule in migration 310 at a time, runs the full-schema test, and demands that migration 310 own test goes red. The file is always restored afterwards.
import fs from "node:fs";
import { spawnSync } from "node:child_process";

const file = "supabase/migrations/310_shop_places_setup.sql";
const original = fs.readFileSync(file, "utf8");
// Not included on purpose: the 20-place limit on SWITCHING A PLACE BACK ON (the test cannot reach it: reactivating stays at 20 or fewer), and "reserved-only stock blocks switching off"
// (reserved can never exceed quantity, so the quantity check already covers it).
const SAVE_ARGS = "uuid, text, text, text, text, text, text, boolean";
const mutants = [
  ["a place with no name is accepted", `  if length(clean_name) not between 1 and 120 then raise exception 'The place needs a name of 1 to 120 characters.'; end if;\n`, ``],
  ["the name is not trimmed", `clean_name text := btrim(coalesce(p_name, ''));`, `clean_name text := coalesce(p_name, '');`],
  ["a lowercase country code is accepted", `  if p_country_code is not null and p_country_code !~ '^[A-Z]{2}$' then raise exception 'The country code must be two capital letters.'; end if;\n`, ``],
  ["an unknown time zone is accepted", `  if p_timezone is not null and not exists (select 1 from pg_timezone_names z where z.name = p_timezone) then raise exception 'That time zone is not recognized.'; end if;\n`, ``],
  ["a shop with no store can add a place", `    if store is null then raise exception 'Set up your store first.'; end if;\n`, ``],
  ["a 21st active place can be added", `    if (select count(*) from public.commerce_locations where storefront_id = store and is_active) >= 20 then raise exception 'You can have at most 20 active places.'; end if;\n`, ``],
  ["another business can edit my place", `where id = p_location_id and client_id = me for update;`, `where id = p_location_id for update;`],
  ["a place with stock can be switched off", `if p_is_active is false and loc.is_active and exists (`, `if false and exists (`],
  ["a spot with no label is accepted", `  if pub is null and priv is null then raise exception 'Give the spot a public or a private label.'; end if;\n`, ``],
  ["an unknown spot kind is accepted", `  if kind_value not in ('aisle','shelf','counter','storage','other') then raise exception 'That kind of spot is not allowed.'; end if;\n`, ``],
  ["a spot can be added to another business's place", `where l.id = p_location_id and l.client_id = me) then raise exception 'That location was not found.'; end if;\n  if p_spot_id is null then`, `where l.id = p_location_id) then raise exception 'That location was not found.'; end if;\n  if p_spot_id is null then`],
  ["a spot can be edited through a different place", `where id = p_spot_id and client_id = me and location_id = p_location_id;`, `where id = p_spot_id and client_id = me;`],
  ["a negative low-stock mark is accepted", `p_low_threshold < 0 or p_low_threshold > 100000`, `p_low_threshold > 100000`],
  ["a spot from another place can be attached", `  if p_spot_id is not null and not exists (select 1 from public.commerce_spots s where s.id = p_spot_id and s.client_id = me and s.location_id = p_location_id) then raise exception 'That spot was not found.'; end if;\n`, ``],
  ["another business's product can be used", `  if not exists (select 1 from public.commerce_product_variants v where v.id = p_variant_id and v.client_id = me) then raise exception 'That product was not found.'; end if;\n`, ``],
  ["changing the mark resets the quantity", `do update set low_threshold = excluded.low_threshold, spot_id = excluded.spot_id, updated_at = now();`, `do update set low_threshold = excluded.low_threshold, spot_id = excluded.spot_id, quantity = excluded.quantity, updated_at = now();`],
  ["an empty spot choice does not clear the old spot", `spot_id = excluded.spot_id, updated_at`, `spot_id = coalesce(excluded.spot_id, public.commerce_location_stock.spot_id), updated_at`],
  ["visitors can save a place", `to authenticated;\ngrant execute on function public.commerce_spot_save`, `to authenticated;\ngrant execute on function public.commerce_location_save(${SAVE_ARGS}) to anon;\ngrant execute on function public.commerce_spot_save`],
  ["visitors can save a spot", `to authenticated;\ngrant execute on function public.commerce_location_set_stock_settings`, `to authenticated;\ngrant execute on function public.commerce_spot_save(uuid, uuid, text, text, text) to anon;\ngrant execute on function public.commerce_location_set_stock_settings`],
  ["visitors can change stock settings", `grant execute on function public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid) to authenticated;`, `grant execute on function public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid) to authenticated;\ngrant execute on function public.commerce_location_set_stock_settings(uuid, uuid, integer, uuid) to anon;`],
];
const runAll = () => spawnSync("node", ["scripts/test-local-full-schema.mjs"], { encoding: "utf8", env: { ...process.env, NXQ_LOCAL_PG_OS_USER: process.env.NXQ_LOCAL_PG_OS_USER || "postgres" }, maxBuffer: 64 * 1024 * 1024 });
const testOk = (out) => /PASS regression 310_shop_places_setup\.test\.sql/.test(out);

let bad = 0;
try {
  const base = runAll();
  const baseOut = `${base.stdout}${base.stderr}`;
  console.log(testOk(baseOut) ? "PASS  untouched migration: its test is green" : "FAIL  untouched migration: its test is not green");
  if (!testOk(baseOut)) bad += 1;
  for (const [name, from, to] of mutants) {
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
console.log(bad ? `\n${bad} control problem(s).` : `\nControl run passed: all ${mutants.length} mutants caught.`);
process.exit(bad ? 1 : 0);
