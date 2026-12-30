// People who work at certain locations (draft 90): the pages, the server functions and the database must agree. Offline: the real rules with a pretend database client, and the text of the draft and the pages.
// Who may really see what is decided by the database and proven in docs/drafts/migrations/90_managers_per_location.test.sql.
import fs from "node:fs";
import { moveToPlace, noPlaces, placeList, placeName, placePerson, placesFrom, placeWords, readPlaces, saveRules } from "../src/lib/places.ts";
import { readStaffAccess } from "../src/lib/staffAccess.ts";
import { createTeamApi } from "../src/lib/teamApi.ts";
import { requestRowsFromRows } from "../src/lib/bookingGateway.ts";
import { locationPage } from "../supabase/functions/_shared/location-page.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const applied = fs.readdirSync("supabase/migrations").find((file) => /_managers_per_location\.sql$/.test(file));
const sql = read(applied ? `supabase/migrations/${applied}` : "docs/drafts/migrations/90_managers_per_location.sql");
const pretend = (answer) => { const asked = []; return { asked, rpc: async (name, args) => { asked.push([name, args]); return answer; } }; };

// ---------- reading ----------
const north = { id: "n", name: "North" }, south = { id: "s", name: "South" }, east = { id: "e", name: "East" };
const all = [north, south, east];
check("without draft 90 there are no locations, and nothing breaks", (await readPlaces(pretend({ data: null, error: { code: "PGRST202", message: "not found" } }))) === noPlaces && (await readPlaces({ rpc: async () => { throw new Error("offline"); } })) === noPlaces);
const found = placesFrom({ places: [north, { id: "", name: "x" }, null, south], in_use: true, rules: { orders: "n", bookings: null, leads: "s" }, people: [{ id: "p", name: "Ana", location_id: null }] });
check("locations, rules and people are read as they come", found.list.length === 2 && found.inUse && found.rules.orders === "n" && found.rules.bookings === "" && found.people[0].placeId === "");
check("nonsense is no locations", placesFrom("x").list.length === 0 && placesFrom(null).inUse === false && placeList({}).length === 0);
check("one, two, or many locations in words", placeWords(all, []) === "the whole business" && placeWords(all, ["n"]) === "North" && placeWords(all, ["n", "s"]) === "North and South" && placeWords(all, ["n", "s", "e"]) === "North, South and 1 more", placeWords(all, ["n", "s", "e"]));
check("a location that was closed is said, never shown as the whole business", placeWords(all, ["gone"]) === "a closed location" && placeName(all, "gone") === "A closed location" && placeName(all, "") === "Whole business");

// ---------- a person's access ----------
const row = { paused: false, client_id: "c", business_name: "Maple", name: "Sam", role: "manager", needs_two_step: false, areas: { orders: "change" }, parts: { store: true, booking: true, website: true } };
const before = readStaffAccess(row), tied = readStaffAccess({ ...row, everywhere: false, places: [north], places_in_use: true });
check("before draft 90 everybody works for the whole business", before.everywhere && !before.placesInUse && before.places.length === 0);
check("a tied person's access names the location", !tied.everywhere && tied.places[0].name === "North" && tied.placesInUse);

// ---------- the calls carry the names the database knows ----------
const parameters = (name) => { const text = sql.slice(sql.indexOf(`create or replace function public.${name}(`)); return [...text.slice(text.indexOf("(") + 1, text.indexOf(")\n") > 0 ? text.indexOf(")\n") : text.indexOf(")")).matchAll(/(?:^|,)\s*(\w+) (?:uuid|text|boolean)/gi)].map((m) => m[1]); };
const db = pretend({ data: null, error: null });
for (const what of ["order", "request", "booking", "lead"]) await moveToPlace(db, what, "id1", "n");
await saveRules(db, { orders: "n", bookings: "", leads: "" }); await placePerson(db, "p", "");
check("every call uses the argument names of the draft", db.asked.length === 6 && db.asked.every(([name, args]) => parameters(name).join() === Object.keys(args).join()), db.asked.map(([name, args]) => `${name}: ${parameters(name)} / ${Object.keys(args)}`).join("; "));
check("no location is sent as nothing, not as an empty word", db.asked[4][1].p_bookings === null && db.asked[5][1].p_location_id === null);
check("only our own words reach the page when something fails", (await moveToPlace(pretend({ error: { code: "P0001", message: "This location is closed." } }), "order", "1", "n")).message === "This location is closed." && /Nothing was changed/.test((await moveToPlace(pretend({ error: { code: "XX000", message: "secret table" } }), "order", "1", "n")).message));

// ---------- the team ----------
const team = pretend({ data: { code: "abc" }, error: null }), api = createTeamApi(team);
await api.invite("a@example.com", "A", "orders"); await api.invite("a@example.com", "A", "orders", ["n"]); await api.change("m", { paused: true }); await api.change("m", { places: [] });
check("a business without locations asks exactly as before draft 90", !("target_places" in team.asked[0][1]) && !("target_places" in team.asked[2][1]));
check("chosen locations are sent, and an empty list frees the person", team.asked[1][1].target_places.join() === "n" && Array.isArray(team.asked[3][1].target_places) && team.asked[3][1].target_places.length === 0);

// ---------- the pages ----------
const pages = { order: "ClientCommerceOrders", request: "ClientCommerceRequests", booking: "ClientBooking", lead: "ClientBusinessLeads" };
check("each kind of work has its location field", Object.entries(pages).every(([what, file]) => new RegExp(`<PlacePick [^>]*what="${what}"`).test(read(`src/pages/${file}.tsx`))));
check("a list from before draft 90 has no location, so no field shows", !("placeId" in requestRowsFromRows([{ id: "1" }])[0]) && requestRowsFromRows([{ id: "1", location_id: null }])[0].placeId === "" && /place === undefined\) return null/.test(read("src/components/PlacePick.tsx")));
check("a tied person never gets the field to move work", /access && !access\.everywhere/.test(read("src/components/PlacePick.tsx")));
const said = [...sql.matchAll(/hint = '(staff_\w+)'/g)].map((m) => m[1]);
check("every refusal has words in the staff portal", said.includes("staff_other_place") && [...new Set(said)].every((hint) => read("src/components/StaffPortal.tsx").includes(hint)), [...new Set(said)].join());

// ---------- every action a tied person could ask is decided ----------
const names = ["supabase/migrations", "docs/drafts/migrations"].flatMap((dir) => fs.readdirSync(dir).filter((file) => /\.sql$/.test(file) && !/\.test\.sql$/.test(file)).flatMap((file) => read(`${dir}/${file}`).split("insert into public.client_staff_actions").slice(1).flatMap((part) => [...part.split(";")[0].matchAll(/\('(\w+)', '(\w+)', '(see|change)'/g)].map((m) => m[1]))));
const list = sql.slice(sql.indexOf("update public.client_staff_actions a set places")).split(";")[0];
const decided = new Map([...list.matchAll(/\('(\w+)', '(item|sorted|shared)'\)/g)].map((m) => [m[1], m[2]]));
const helper = sql.slice(sql.indexOf("function public.nxq_staff_item_here")).split("$$;")[0];
check("only real actions are opened for tied people", decided.size > 10 && [...decided.keys()].every((name) => names.includes(name)), [...decided.keys()].filter((name) => !names.includes(name)).join());
check("an action about one item is known to the check that asks whose it is", [...decided].filter(([, how]) => how === "item").every(([name]) => helper.includes(`'${name}'`)));
const body = (name) => { const text = sql.slice(sql.lastIndexOf(`function public.${name}(`)); return text.slice(0, text.indexOf("$$;") > 0 ? text.indexOf("$$;") : undefined); };
const unsorted = [...decided].filter(([, how]) => how === "sorted").map(([name]) => name).filter((name) => name !== "get_my_booking_setup" && !(sql.includes(`function public.${name}(`) && body(name).includes("nxq_work_places")));
check("the booking page's own answer is sorted in the helper it is made by", body("nxq_booking_setup_json").includes("nxq_work_places"));
check("an action that promises a sorted list really sorts it", unsorted.length === 0, unsorted.join());

// ---------- a message from a location's own page ----------
const location = { status: "active", seo_slug: "north-side", display_name: "North", city: "Paradise", state_region: "CA" };
const lead = read("supabase/functions/ingest-business-lead/index.ts"), form = read("templates/business-v2/lead-form.js");
const made = (multiPage) => locationPage({ businessName: "Maple", location, services: [], look: { multiPage }, styled: true, siteUrl: "https://maple.example" });
check("the message link on a location's page names the location", made(true).includes('href="/contact.html?place=north-side"') && made(false).includes('href="/?place=north-side#contact"'));
check("the form passes it on, and both templates do the same", form.includes('.get("place")') && form === read("templates/business-v1/lead-form.js"));
const ownOnly = (text) => /from\("client_locations"\)\.select\("id"\)\.eq\("client_id",clientId\)\.eq\("seo_slug",place\)\.eq\("status","active"\)/.test(text);
check("the server only takes an open location of the same client", ownOnly(lead) && /leadLocation\(admin,form\.client_id,/.test(lead));
check("a location that is not found never stops the message", /\.\.\.\(locationId\?\{location_id:locationId\}:\{\}\)/.test(lead) && !/found\.error\)throw/.test(lead));
check("control: a location of somebody else would be caught", !ownOnly(lead.replace('.eq("client_id",clientId)', "")));

if (failures) { console.log(`\n${failures} check(s) failed.`); process.exit(1); }
console.log("\nAll location checks passed (offline).");
