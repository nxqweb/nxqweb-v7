// Offline test: the owner's login on a client page gets the clear note; clients, staff, signed-out visitors and every failed read get the page as usual.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
const stub = 'data:text/javascript,export const supabase = null; export const isSupabaseConfigured = false;';
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(s, c, n) { return s === "./supabaseClient" ? { url: ${JSON.stringify(stub)}, shortCircuit: true } : n(s, c); }`)}`, import.meta.url);
const store = new Map();
globalThis.window = { sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
const { ownerWithoutClient } = await import("../src/lib/ownerOnClientPage.ts");
const asked = [];
const db = ({ user = "u1", owner = false, client = false, broken = "" }) => ({
  auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) },
  from: (table) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { asked.push(table); return broken === table ? { data: null, error: { message: "no" } } : { data: (table === "owner_users" ? owner : client) ? { id: "x" } : null, error: null }; } }) }) }),
});
assert.equal(await ownerWithoutClient(db({ owner: true })), true, "the owner without a client account");
assert.equal(await ownerWithoutClient(db({ owner: true, client: true })), false, "an owner who also has a client account sees their portal");
assert.equal(await ownerWithoutClient(db({ owner: true, broken: "owner_users" })), false);
assert.equal(await ownerWithoutClient(db({ owner: true, broken: "clients" })), false);
assert.equal(await ownerWithoutClient(db({ user: "" })), false, "signed out");
assert.equal(await ownerWithoutClient(null), false, "no database connected");
assert.equal(await ownerWithoutClient({ auth: { getSession: async () => { throw new Error("offline"); } } }), false);
asked.length = 0;
assert.equal(await ownerWithoutClient(db({ user: "c1", client: true })), false);
assert.equal(await ownerWithoutClient(db({ user: "c1", client: true })), false);
assert.deepEqual(asked, ["owner_users"], "a client is asked about once per tab, not on every page");
assert.equal(await ownerWithoutClient(db({ user: "u1", owner: true })), true, "another login in the same tab is asked about again");
const app = fs.readFileSync("src/App.tsx", "utf8");
assert.ok(/\(inPortal \|\| ownerHere\) && normalizePath\(window\.location\.pathname\) !== "\/client\/settings" \? <Around><OwnerOnClientPage onFound=\{foundOwner\} \/><\/Around>/.test(app) && /\{ownerHere \? null : /.test(app), "App shows the note in place of the page");
console.log("PASS  the owner's login on a client page gets the clear note, everyone else gets the page");
