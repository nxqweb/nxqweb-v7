// "Delete my data": the worker goes files, rows, login, done; it can be cut off anywhere and go on; one that fails never stops the others. No network.
// That the rows are really gone from every table is tested on a real database: docs/drafts/migrations/64_delete_my_data.test.sql.
import { runDueDeletions } from "../supabase/functions/_shared/data-deletion.mjs";
import { deletionLine, runningDeletion, stepsByHand } from "../src/lib/deletionWords.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
function pretend(clients, { stuck = "", loginBreaks = 0 } = {}) {
  const log = []; const waiting = Object.keys(clients); let breaks = loginBreaks;
  return { log, clients, waiting, store: {
    nextDue: async () => waiting.shift() ?? null,
    files: async (id) => clients[id].files.slice(0, 2),
    removeFiles: async (bucket, paths) => { log.push(`files ${bucket} ${paths.length}`); for (const client of Object.values(clients)) client.files = client.files.filter((file) => file.path === stuck || file.bucket !== bucket || !paths.includes(file.path)); },
    erase: async (id) => { if (clients[id].files.length) throw new Error("Files must be removed first."); log.push(`erase ${id}`); return { login: clients[id].login }; },
    removeLogin: async (login) => { if (breaks) { breaks -= 1; throw new Error("The login could not be removed."); } log.push(`login ${login}`); },
    finish: async (id) => { log.push(`finish ${id}`); }, note: async (id, problem) => { log.push(`note ${id} ${problem}`); },
  } };
}
const file = (bucket, path) => ({ bucket, path });

const plain = pretend({ a: { files: [file("x", "a/1"), file("y", "a/2"), file("x", "a/3")], login: "la" }, b: { files: [], login: null } });
const first = await runDueDeletions(plain.store);
check("files, then rows, then the login, then done", plain.log.join("|") === "files x 1|files y 1|files x 1|erase a|login la|finish a|erase b|finish b", plain.log.join("|"));
check("both clients counted, no problems", first.done === 2 && first.problems.length === 0);
const stuck = pretend({ a: { files: [file("x", "a/1")], login: "la" }, b: { files: [], login: "lb" } }, { stuck: "a/1" });
const second = await runDueDeletions(stuck.store);
check("a file that will not go stops that client before any row is touched, and the next client still goes", !stuck.log.includes("erase a") && stuck.log.includes("finish b") && second.problems.length === 1 && stuck.log.some((line) => line.startsWith("note a")), stuck.log.join("|"));
const cut = pretend({ a: { files: [], login: "la" } }, { loginBreaks: 1 });
await runDueDeletions(cut.store); cut.waiting.push("a"); await runDueDeletions(cut.store);
check("a login that could not be removed is tried again, and only then it counts as done", cut.log.filter((line) => line.startsWith("finish")).length === 1 && cut.log.indexOf("login la") < cut.log.indexOf("finish a"), cut.log.join("|"));
let clock = 0; const slow = pretend(Object.fromEntries("abcdefgh".split("").map((id) => [id, { files: [], login: null }])));
const third = await runDueDeletions(slow.store, () => (clock += 20_000));
check("it stops in time and leaves the rest for the next run", third.done > 0 && third.done < 5 && slow.waiting.length > 0, String(third.done));

const now = new Date("2026-12-25T12:00:00Z"); const item = { id: "1", code: "DSR-1", status: "queued", erase_after: "2027-01-24T12:00:00Z", reason: "asked", business_name: "Shop", still_paying: false, problem: null, by_hand: null };
check("the owner reads the truth: planned, still paying, switched off, due, waiting for proof", /deleted after/.test(deletionLine(item, true, now)) && /nothing is deleted/.test(deletionLine({ ...item, still_paying: true }, true, now)) && /switched off/.test(deletionLine(item, false, now))
  && /tonight/.test(deletionLine({ ...item, erase_after: "2026-12-24T00:00:00Z" }, true, now)) && /not confirmed/.test(deletionLine({ ...item, status: "identity_check" }, true, now)));
check("what is left by hand is listed per service", stepsByHand({ ...item, by_hand: { websites: [{ netlify_site_id: "s1", github: "o/r", address: "https://a.test" }, {}], stripe_customer: "cus_1" } }).length === 3 && stepsByHand(item).length === 0);
check("an old request without proof is not shown as running", runningDeletion([{ id: "1", request_type: "delete", status: "identity_check", due_at: null }, { id: "2", request_type: "export", status: "queued", due_at: null }]) === null && runningDeletion([{ id: "3", request_type: "delete", status: "queued", due_at: null }])?.id === "3");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll data deletion checks passed.");
process.exit(failures ? 1 : 0);
