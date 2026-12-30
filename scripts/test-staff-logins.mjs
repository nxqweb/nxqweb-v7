// Staff logins (draft 76): the pages and the database must agree about what a role may do. Offline: the real rules, a pretend database client, and the text of the draft and the pages.
// Pinned: every call a staff page makes is on the draft's list or hidden from staff, nothing about billing, deleting, settings or the team is on it, and it all stays off until the draft is applied.
import fs from "node:fs";
import path from "node:path";
import { isMainLogin, mayChange, readStaffAccess, setStaffNow, staffPageFor, staffRoles, staffTabs, tabsForStaff } from "../src/lib/staffAccess.ts";
import { openStaffDoor } from "../src/lib/staffDoor.ts";
import { numbersFromEverything } from "../src/lib/orderPages.ts";
import { bookingSection, firstTasks, greeting, leadSection, orderSection, productSection, requestSection } from "../src/lib/staffHome.ts";
import { staffLoginsOn, staffMark } from "../src/lib/staffConfig.ts";
import { createTeamApi, inviteLink, readTeam } from "../src/lib/teamApi.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (file) => fs.readFileSync(file, "utf8");
const inMigrations = fs.readdirSync("supabase/migrations").find((file) => /_staff_logins\.sql$/.test(file));
const sql = read(inMigrations ? `supabase/migrations/${inMigrations}` : "docs/drafts/migrations/76_staff_logins.sql");
const app = read("src/App.tsx");

// ---------- the same roles on both sides ----------
const block = (table) => sql.slice(sql.indexOf(`insert into public.${table}`)).split(";")[0];
const dbRoles = [...block("client_staff_roles").matchAll(/\('(\w+)', '(\w+)', '(see|change)'\)/g)].map((m) => ({ role: m[1], area: m[2], level: m[3] }));
// Later database changes add their own rows (migration 355 on), so those are read too, wherever they are.
const laterRows = ["supabase/migrations", "docs/drafts/migrations"].flatMap((dir) => fs.readdirSync(dir).filter((file) => /\.sql$/.test(file) && !/\.test\.sql$|_staff_logins\.sql$/.test(file)).map((file) => read(`${dir}/${file}`)))
  .flatMap((text) => text.split("insert into public.client_staff_actions").slice(1).map((part) => part.split(";")[0])).join("\n");
const actions = new Map([...`${block("client_staff_actions")}\n${laterRows}`.matchAll(/\('(\w+)', '(\w+)', '(see|change)'/g)].map((m) => [m[1], { area: m[2], level: m[3] }]));
check("the draft and the pages know the same five roles", dbRoles.length > 15 && [...new Set(dbRoles.map((r) => r.role))].sort().join() === staffRoles.map((r) => r.key).sort().join());
check("every action is in an area some role reaches", actions.size > 25 && [...actions.values()].every((a) => dbRoles.some((r) => r.area === a.area)));
const access = (role, parts = { store: true, booking: true, website: true }) => readStaffAccess({ paused: false, client_id: "c1", business_name: "Maple", name: "Sam", role, needs_two_step: false, areas: Object.fromEntries(dbRoles.filter((r) => r.role === role).map((r) => [r.area, r.level])), parts });

// ---------- nothing on the list that belongs to the main account ----------
const never = /delete|remove|bill|plan|refund|settings$|password|domain|team|staff|invite|storefront|payment_settings|export|account|assistant|receptionist|test_order|test_commerce/i;
const allowedAnyway = new Set(["get_my_commerce_request_settings"]); // only read, for the kinds of requests the store takes
check("billing, deleting, settings and the team are not on the staff list", [...actions.keys()].every((name) => !never.test(name) || allowedAnyway.has(name)), [...actions.keys()].filter((n) => never.test(n)).join());
check("only a manager may say that money arrived", dbRoles.filter((r) => r.area === "money").map((r) => r.role).join() === "manager" && [...actions].filter(([, a]) => a.area === "money").length === 2);
check("the view-only role changes nothing", dbRoles.filter((r) => r.role === "viewer").every((r) => r.level === "see"));

// ---------- every call on a staff page ----------
const pageFile = Object.fromEntries([...app.matchAll(/path === "(\/client[^"]*)"\) return <(\w+)/g)].map((m) => [m[1], m[2]]));
const routes = staffTabs.flatMap((tab) => tab.pages);
check("every staff page is a real page", routes.every((page) => pageFile[page.href]), routes.filter((p) => !pageFile[p.href]).map((p) => p.href).join());
// The files behind the pages. "Show or hide" is the staff side's own page.
const files = {
  "/client/commerce/orders": ["src/pages/ClientCommerceOrders.tsx"], "/client/commerce/requests": ["src/pages/ClientCommerceRequests.tsx"], "/client/commerce/products": ["src/pages/ClientCommerceProducts.tsx"],
  "/client/commerce/images": ["src/pages/ClientCommerceProductImages.tsx", "src/components/ProductImageManager.tsx", "src/components/StorePhotoChecks.tsx", "src/lib/storePhotoUpload.ts", "src/lib/storageUploadAuthorization.ts"],
  "/client/commerce/live": ["src/components/StaffShowProducts.tsx"], "/client/commerce/inventory": ["src/pages/ClientCommerceInventory.tsx"], "/client/commerce/categories": ["src/pages/ClientCommerceCategories.tsx"],
  "/client/booking": ["src/pages/ClientBooking.tsx", "src/components/BookingAppointmentItem.tsx", "src/lib/bookingAppointments.ts"], "/client/today": ["src/pages/ClientBookingToday.tsx"],
  "/client/business/leads": ["src/pages/ClientBusinessLeads.tsx"], "/client/business/reports": ["src/pages/ClientBusinessReports.tsx"],
};
check("this test knows the files of every staff page (add a new page here)", routes.every((page) => files[page.href]) && Object.keys(files).length === routes.length);
// Calls that stay in a page for the main account. Each one must sit behind isMainLogin() there, which the browser check looks at too.
const mainOnly = new Set(["create_my_commerce_test_order", "save_my_commerce_request_settings", "create_protected_test_commerce_request", "delete_my_commerce_category"]);
const calls = (file) => [...read(file).matchAll(/\.rpc\(\s*"(\w+)"/g)].map((m) => m[1]);
const lost = Object.entries(files).flatMap(([href, list]) => list.flatMap(calls).filter((name) => !actions.has(name) && !mainOnly.has(name)).map((name) => `${href}: ${name}`));
check("every database call on a staff page is on the draft's list, or is a named main-account-only one", lost.length === 0, lost.join(", "));
const wrong = Object.entries(files).flatMap(([href, list]) => { const page = routes.find((p) => p.href === href); return list.flatMap(calls).filter((name) => actions.has(name) && actions.get(name).level === "see" && actions.get(name).area !== page.area).map((name) => `${href}: ${name}`); });
check("a page only reads the area its tab promises", wrong.length === 0, wrong.join(", "));
// The booking pages go through a gateway: the calls behind the gateway parts staff use.
const gateway = read("src/lib/bookingSupabaseGateway.ts");
const viaGateway = ["load", "listRequests", "updateRequest"].map((name) => gateway.match(new RegExp(`async ${name}\\([^)]*\\) \\{[^\\n]*rpc\\("(\\w+)"`))?.[1]);
viaGateway.push(...calls("src/lib/bookingEmails.ts").filter((name) => name.startsWith("get_my_")));
check("the booking calls staff use are on the list", viaGateway.length === 4 && viaGateway.every((name) => actions.has(name)), viaGateway.join());
// Tables a staff page reads directly need a read rule in the draft, and the rule must be for reading only.
const tables = [...new Set(Object.values(files).flat().flatMap((file) => [...read(file).matchAll(/(?:supabase|client)!?\.from\("(\w+)"\)/g)].map((m) => m[1])))];
check("every table a staff page reads has a read-only rule for that area", tables.length === 5 && tables.every((table) => new RegExp(`create policy \\w+ on public\\.${table} for select to authenticated using \\(client_id = \\(select public\\.nxq_staff_client\\('\\w+'\\)\\)\\)`).test(sql)), tables.join());
check("no staff page reaches for an edge function without hiding it", ["/client/commerce/orders", "/client/commerce/inventory", "/client/commerce/categories", "/client/booking", "/client/business/leads", "/client/business/reports"].every((href) => files[href].every((file) => !/functions\.invoke/.test(read(file)))) && /isMainLogin\(\) && file\.scan_status === "clean"/.test(read("src/pages/ClientCommerceRequests.tsx")) && /isMainLogin\(\) && talkGateway \?/.test(read("src/pages/ClientCommerceProducts.tsx")) && /isMainLogin\(\) && going\?\.card\?\.state === "paid"/.test(read("src/pages/ClientCommerceOrders.tsx")));

// The start page reads too: only looking, and each question only when the role reaches that area.
const homeRead = read("src/lib/staffHomeRead.ts"), homeCalls = calls("src/lib/staffHomeRead.ts"), numberCalls = [...new Set(calls("src/lib/orderPages.ts"))];
check("the start page only asks what staff may look at", homeCalls.length === 2 && homeCalls.every((name) => actions.get(name)?.level === "see"), homeCalls.join());
check("the order and store numbers are asked with functions staff may look at", numberCalls.length === 5 && numberCalls.every((name) => actions.get(name)?.level === "see") && /access\.areas\.orders\) \{\s*jobs\.push\(\{ name: "orders", run: async \(\) => \{ const \{ numbers, error \} = await readOrderNumbers\(/.test(homeRead) && /access\.areas\.products\) jobs\.push\(\{ name: "products", run: async \(\) => productSection\(await ask\(readStoreNumbers\(/.test(homeRead), numberCalls.join());
check("each question waits for its area and part", homeCalls.every((name) => { const at = homeRead.lastIndexOf("if (access.parts.", homeRead.indexOf(`"${name}"`)); return at > 0 && homeRead.slice(at, at + 90).includes(`access.areas.${actions.get(name).area}`); }) && /access\.parts\.booking && access\.areas\.bookings/.test(homeRead));

// ---------- who sees which page ----------
const hrefs = (who) => tabsForStaff(who).flatMap((tab) => tab.pages.map((page) => page.href));
check("a manager sees every staff page, and still none of the main account's", hrefs(access("manager")).length === routes.length && ["/client/billing", "/client/team", "/client/settings", "/client/account", "/client/domain", "/client/files", "/client/business", "/client/commerce", "/client/commerce/setup", "/client/security-privacy"].every((href) => !staffPageFor(access("manager"), href)));
check("the products role sees products and nothing about customers", hrefs(access("products")).every((href) => /commerce\/(products|images|live|inventory|categories)$/.test(href)) && hrefs(access("products")).length === 5);
check("the bookings role sees bookings and leads", hrefs(access("bookings")).join() === "/client/booking,/client/today,/client/business/leads");
check("view only gets no page that is only for changing", !hrefs(access("viewer")).some((href) => /images|live/.test(href)));
check("a part the business does not have is not shown", hrefs(access("manager", { store: false, booking: true, website: false })).join() === "/client/booking,/client/today");
check("a tab with one page carries that page's name", tabsForStaff(access("bookings")).map((tab) => tab.label).join() === "Bookings,Leads");
check("a broken or foreign answer never opens anything", readStaffAccess(null) === null && readStaffAccess({ client_id: "c1", role: "owner" }) === null && readStaffAccess({ role: "manager" }) === null && readStaffAccess({ paused: true }) === "paused");
check("an unknown level counts as no access", Object.keys(readStaffAccess({ client_id: "c", role: "viewer", areas: { orders: "all", leads: "see" } }).areas).join() === "leads");
check("the main account may do everything on every page", isMainLogin() && mayChange("money"));
setStaffNow(access("orders"));
check("the orders role may change orders, not products or money", !isMainLogin() && mayChange("orders") && !mayChange("products") && !mayChange("money"));
setStaffNow(null);

// ---------- the start page: numbers and what waits ----------
const now = Date.parse("2026-12-27T20:00:00Z"), LA = "America/Los_Angeles";
const order = (id, placed_at, payment_status, fulfillment_status, extra = {}) => ({ id, order_number: id, placed_at, payment_status, fulfillment_status, ...extra });
const shop = { orders: [order("A", "2026-12-27T19:00:00Z", "paid", "new"), order("B", "2026-12-22T19:00:00Z", "paid", "processing"), order("C", "2026-12-27T01:00:00Z", "pending", "new"), order("D", "2026-12-27T19:00:00Z", "paid", "new", { is_test: true }), order("E", "2026-12-20T19:00:00Z", "paid", "ready_for_pickup"), order("F", "2026-12-20T19:00:00Z", "refunded", "refunded")] };
const counted = (answer) => numbersFromEverything(answer, "2026-12-27T08:00:00Z"); // midnight in Los Angeles
const say = (section) => section.tiles.map((one) => `${one.key}=${one.value}`).join();
check("orders: today, to pack, pickup; practice orders never count", say(orderSection(counted(shop), access("orders"), now, LA)) === "orders-today=1,to-send=2,pickup=1", say(orderSection(counted(shop), access("orders"), now, LA)));
check("only a manager is told that money has to be confirmed", say(orderSection(counted(shop), access("manager"), now, LA)).endsWith("payment=1"));
check("the order that waits longest comes first", orderSection(counted(shop), access("orders"), now, LA).tasks.map((task) => `${task.title}: ${task.note}`).join() === "Pack order B: Paid, waiting for 5 days,Pack order A: Paid, waiting since today");
check("only new customer requests wait", requestSection([{ id: 1, status: "new", customer_name: "Lee", created_at: "2026-12-26T20:00:00Z" }, { id: 2, status: "completed" }], now, LA).tasks.map((task) => task.note).join() === "Customer request, waiting since yesterday" && requestSection([], now).tiles.length === 0);
check("sold out is not counted twice as running low", say(productSection({ summary: { products: 9, low_stock_variants: 4, out_of_stock_variants: 1 } })) === "products=9,sold-out=1,low=3");
check("a store that does not count stock is not called sold out", say(productSection({ storefront: { inventory_tracking_enabled: false }, summary: { products: 9, out_of_stock_variants: 9 } })) === "products=9");
const visit = (id, starts, requestId = null) => ({ id, requestId, startsAtMs: Date.parse(starts), endsAtMs: Date.parse(starts) + 3600000 });
const wish = (id, at) => ({ id, status: "requested", requestedStartAt: at, contactName: "Noor", contactEmail: "", contactPhone: "", serviceName: "" });
const calendar = bookingSection([visit("1", "2026-12-27T22:00:00Z", "r1"), visit("2", "2026-12-28T07:30:00Z"), visit("3", "2026-12-29T18:00:00Z")], [wish("r1", "2026-12-27T22:00:00Z"), wish("r2", "2026-12-30T18:00:00Z")], LA, now);
check("appointments: today in the business's own time, and only unanswered wishes wait", say(calendar) === "appointments=2,to-answer=1" && calendar.tiles[0].note === "Next at 2:00 PM", JSON.stringify(calendar.tiles));
check("the week starts today and counts each day", calendar.week.map((day) => `${day.day}${day.count}`).join() === "Today2,Mon0,Tue1,Wed0,Thu0,Fri0,Sat0", JSON.stringify(calendar.week));
check("a full page of leads says there may be more", leadSection({ rows: [{ id: 1, status: "new" }], has_more: true }, now).tiles[0].value === "1+");
const mix = firstTasks([Array.from({ length: 20 }, (_, i) => ({ key: `o${i}` })), [{ key: "b" }], []]);
check("many orders never push out the one booking request", mix.shown.map((task) => task.key).join() === "o0,b,o1,o2,o3,o4" && mix.more === 15 && firstTasks([]).shown.length === 0);
check("broken answers show zeros, never a crash", say(orderSection(counted(null), access("orders"), now)) === "orders-today=0,to-send=0" && leadSection("x", now).tasks.length === 0 && productSection([]).tiles.length === 3);
check("the greeting fits the hour and a missing name", greeting("Sam", 9) === "Good morning, Sam" && greeting(" ", 20) === "Good evening");

// ---------- the door ----------
const asked = []; const refused = [];
const client = { rpc(name, args) { asked.push([name, args]); const error = args?.action === "set_my_commerce_product_live" ? { message: "no", hint: "staff_not_allowed" } : null; return { then: (ok, no) => Promise.resolve({ data: 1, error }).then(ok, no) }; } };
openStaffDoor(client, (hint) => refused.push(hint)); openStaffDoor(client, () => refused.push("twice"));
await client.rpc("get_my_commerce_orders"); await client.rpc("my_staff_access"); await client.rpc("staff_leave");
const no = await client.rpc("set_my_commerce_product_live", { product_uuid: "p", make_active: true });
check("every business call goes through staff_do with its name and details", JSON.stringify(asked[0]) === JSON.stringify(["staff_do", { action: "get_my_commerce_orders", details: {} }]) && JSON.stringify(asked[3]) === JSON.stringify(["staff_do", { action: "set_my_commerce_product_live", details: { product_uuid: "p", make_active: true } }]));
check("the staff member's own calls go straight", asked[1][0] === "my_staff_access" && asked[2][0] === "staff_leave" && asked.length === 4);
check("a refusal is told once and still reaches the page", refused.join() === "staff_not_allowed" && no.error.hint === "staff_not_allowed");

// ---------- the team page ----------
check("an answer that is no team is an error, not an empty team", readTeam(null) === null && readTeam({}) === null && readTeam({ seats: 0 }).members.length === 0);
const db = (error, data = null) => createTeamApi({ rpc: async () => ({ data, error }) });
check("the database's own sentence is shown, a technical one is not", (await db({ code: "P0001", message: "All staff logins of your plan are in use." }).invite("a@b.co", "A", "viewer")).message.startsWith("All staff") && !/relation/.test((await db({ code: "42P01", message: "relation x" }).load()).message));
check("an invitation without a code is a failure", (await db(null, {}).invite("a@b.co", "A", "viewer")).ok === false && (await db(null, { code: "abc" }).invite("a@b.co", "A", "viewer")).value.code === "abc");
check("the code sits behind the #, so no server log ever holds it", inviteLink("https://x.example", "abc") === "https://x.example/portal/join#invite=abc");
const join = read("src/pages/PortalJoin.tsx");
check("joining a team never creates a business", !/business_name/.test(join) && /auth\.signUp\(/.test(join) && !/\bdata:/.test(join));
check("the database keeps only a fingerprint of the code", /code_hash/.test(sql) && !/insert into public\.client_staff_invites\([^)]*\bcode\b[^_]/.test(sql));

// ---------- off until the owner says so ----------
check(inMigrations ? "the draft is applied, the switch may be on" : "staff logins are off while the database update is only a draft", inMigrations || staffLoginsOn === false);
check("every plan starts with no staff logins", /\('starter', 0\), \('growth', 0\), \('intelligence', 0\), \('enterprise', 0\)|select [^;]*, 0 |default 0/.test(sql));
check("while it is off nobody is treated as staff", staffLoginsOn || staffMark() === "");
check("the login page asks about staff only when it is on", /staffLoginsOn \? await openAsStaff\(supabase, userId\) : null/.test(read("src/pages/PortalLogin.tsx")));
check("logging out and a new login forget the staff mark", /unmarkStaff\(\)/.test(read("src/lib/signOut.ts")) && /unmarkStaff\(\);\s*const ownerResult/.test(read("src/pages/PortalLogin.tsx")));
check("staff get their own frame, without the main account's extras", /return onStaffSide\(\) \? <StaffPortal><PageRoutes \/><\/StaffPortal> : <PageRoutes \/>/.test(app) && /const inPortal = [^;]*&& !onStaffSide\(\);/.test(app) && !/ReportProblem|ReferralClaimer|ClientPortalTopCards/.test(read("src/components/StaffPortal.tsx")));
// A new page of the portal is closed to staff until somebody adds it on purpose.
check("a page that is not listed sends staff back to their start page", /if \(!page && path !== "\/client"\) \{ window\.location\.replace\("\/client"\); return null; \}/.test(read("src/components/StaffPortal.tsx")));
check("the browser check is there", fs.existsSync(path.join("scripts", "manual", "staff-logins-e2e.mjs")));

if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");
