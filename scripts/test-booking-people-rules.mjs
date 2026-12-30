// Offline checks for the visitor "pick a person" rules (src/lib/bookingPeopleRules.ts, drafts 30 and 32). Pure rules only.
import assert from "node:assert/strict";
import { parsePublicStaff, chosenPersonKey } from "../src/lib/bookingPeopleRules.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
ok("good rows are kept in order", () => assert.deepEqual(parsePublicStaff([{ staff_key: "maria", display_name: "Maria" }, { staff_key: "tony-2", display_name: " Tony " }]), [{ staffKey: "maria", displayName: "Maria" }, { staffKey: "tony-2", displayName: "Tony" }]));
ok("junk rows, bad keys, blank names and duplicate keys are dropped", () => assert.deepEqual(parsePublicStaff([null, 5, "x", { staff_key: "Bad Key", display_name: "X" }, { staff_key: "ok", display_name: "  " }, { staff_key: "-x", display_name: "Y" }, { staff_key: "a", display_name: "A" }, { staff_key: "a", display_name: "A again" }]).map((p) => p.staffKey), ["a"]));
ok("a non-list answer gives an empty list", () => { for (const v of [null, undefined, {}, "x", 3]) assert.deepEqual(parsePublicStaff(v), []); });
ok("at most 50 people are kept", () => assert.equal(parsePublicStaff(Array.from({ length: 80 }, (_, i) => ({ staff_key: `p${i}`, display_name: `P ${i}` }))).length, 50));
ok("a pick that is not on the list means anyone", () => { const list = [{ staffKey: "maria", displayName: "Maria" }]; assert.equal(chosenPersonKey("maria", list), "maria"); for (const v of ["", "tony", "MARIA", "../x"]) assert.equal(chosenPersonKey(v, list), ""); assert.equal(chosenPersonKey("maria", []), ""); });
console.log(`booking people rules: ${n} checks passed`);
