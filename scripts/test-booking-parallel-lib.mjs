// Offline checks for the "people at the same time" number rules in the owner card (src/lib/bookingParallel.ts).
import assert from "node:assert/strict";
import { parseParallelSlots, friendlyParallelSlotsError, parallelSlotsMax } from "../src/lib/bookingParallel.ts";
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log("PASS", name); };
ok("the limit is 200", () => assert.equal(parallelSlotsMax, 200));
ok("1, 2, 20, 21, 150 and 200 are accepted", () => { for (const v of ["1", "2", "20", "21", "150", "200", " 7 "]) assert.equal(parseParallelSlots(v), Number(v.trim())); });
ok("0, 201, 1000, negatives, decimals, words and blanks are refused", () => { for (const v of ["0", "201", "999", "1000", "-3", "2.5", "abc", "", "  ", "1e2", "0x10"]) assert.equal(parseParallelSlots(v), null, v); });
ok("the server range message is shown with the server's own number", () => { assert.equal(friendlyParallelSlotsError("Choose a number from 1 to 20."), "Choose a number from 1 to 20."); assert.equal(friendlyParallelSlotsError("Choose a number from 1 to 200."), "Choose a number from 1 to 200."); });
ok("the lowering refusal and unknown errors have plain words", () => { assert.match(friendlyParallelSlotsError("Some confirmed appointments use the places you are removing. Cancel or move them first."), /Cancel or move them first/); assert.match(friendlyParallelSlotsError("boom"), /could not be saved/); assert.match(friendlyParallelSlotsError(null), /could not be saved/); });
console.log(`booking parallel lib: ${n} checks passed`);
