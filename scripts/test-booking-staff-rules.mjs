// Offline checks for the booking staff list rules (src/lib/bookingStaffRules.ts, draft 30). Pure rules only.
import assert from "node:assert/strict";
import { cleanStaffName, parseStaffList, friendlyStaffError, staffListMax } from "../src/lib/bookingStaffRules.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
ok("names are trimmed and inner spaces collapsed", () => assert.equal(cleanStaffName("  Maria   Lopez "), "Maria Lopez"));
ok("2 and 60 characters pass; 1, 61, blank, null and numbers-as-junk do not", () => {
  assert.equal(cleanStaffName("Al"), "Al"); assert.equal(cleanStaffName("x".repeat(60)), "x".repeat(60));
  for (const v of ["A", " A ", "x".repeat(61), "", "   ", null, undefined]) assert.equal(cleanStaffName(v), null, String(v));
});
ok("the list limit is 50", () => assert.equal(staffListMax, 50));
ok("the list parser keeps good rows and drops junk", () => {
  const list = parseStaffList([{ id: "a", staff_key: "maria", display_name: "Maria", status: "active" }, null, 5, "x", { id: "", display_name: "No id" }, { id: "b", display_name: "" }, { id: "c", staff_key: "tony", display_name: "Tony", status: "inactive" }, { id: "d", display_name: "Odd", status: "away" }]);
  assert.deepEqual(list.map((p) => [p.id, p.displayName, p.status]), [["a", "Maria", "active"], ["c", "Tony", "inactive"], ["d", "Odd", "inactive"]]);
});
ok("a non-list answer gives an empty list", () => { for (const v of [null, undefined, {}, "x", 3]) assert.deepEqual(parseStaffList(v), []); });
ok("server refusals have plain words and unknown errors are generic", () => {
  assert.equal(friendlyStaffError("That name is already on your list."), "That name is already on your list.");
  assert.match(friendlyStaffError("Use a name of 2 to 60 characters."), /2 to 60/);
  assert.match(friendlyStaffError("You can list up to 50 people."), /up to 50/);
  assert.match(friendlyStaffError("This person has upcoming appointments. Cancel or move them first."), /Cancel or move them first, then pause/);
  assert.match(friendlyStaffError("That person was not found."), /Reload/);
  assert.match(friendlyStaffError("boom"), /could not be saved/); assert.match(friendlyStaffError(null), /could not be saved/);
});
console.log(`booking staff rules: ${n} checks passed`);
