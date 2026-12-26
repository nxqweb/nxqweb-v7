// Offline test: "Who to ask" on the Reviews page (review requests after a booking). The database half is draft 43 with its own sidecar test in the local full-schema harness.
import fs from "node:fs";
import { askEmail, askMessage, askPhone, friendlyAskError, leaveOutReasons, mailtoLink, recentLabel, reviewAsksFromRow, smsLink, visitLabel } from "../src/lib/reviewAsks.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const url = "https://g.page/r/abc/review";

// ---- fair asking
const ann = askMessage({ name: "Ann Lee" }, "Ask Shop", url);
const bob = askMessage({ name: "Bob" }, "Ask Shop", url);
check("everybody gets the same words and link, only the first name changes", ann.sms.replace("Ann", "Bob") === bob.sms && ann.body.replace("Ann", "Bob") === bob.body && ann.subject === bob.subject && ann.sms.includes(url) && ann.body.includes(url));
check("no reward, no pressure for a good score, and a way to say no", !/\b(free|discount|coupon|gift|win|prize|5 stars?|five stars?|positive|happy)\b/i.test(ann.sms + ann.subject + ann.body) && /rather not get messages/.test(ann.body));
check("the only reasons to leave somebody out are the three neutral ones", leaveOutReasons.map((r) => r.value).join() === "no_show,do_not_contact,not_a_customer" && !/unhappy|upset|angry|complain|bad/i.test(JSON.stringify(leaveOutReasons)));
const sql = read("docs/drafts/migrations/43_review_asks_after_bookings.sql");
check("the database allows exactly the same reasons and channels", sql.includes("reason in ('no_show', 'do_not_contact', 'not_a_customer')") && sql.includes("channel in ('email', 'text', 'in_person')"));
const screen = read("src/components/ReviewAsks.tsx");
check("the screen never asks how the visit went and never offers a private route for unhappy customers", !/rating|how did it go|unhappy|private note|satisf/i.test(screen.replace(/^\/\/.*$/gm, "")));

// ---- names and odd input
check("a name that is not a plain first name is left out of the greeting", ["", "Customer", "5551234", "<b>x</b>", "x@y.co"].every((name) => askMessage({ name }, "Ask Shop", url).sms.startsWith("Thanks for choosing")) && askMessage({ name: "Zoë Q" }, "", url).sms.startsWith("Hi Zoë!"));
check("an address that could add another recipient or header is refused", ["a@b.co?bcc=x@y.co", "a@b.co,c@d.co", "a@b.co\nBcc: x@y.co", "a b@c.co", "a@b", "", null, 5].every((v) => askEmail(v) === "" && mailtoLink(String(v ?? ""), "s", "b") === "") && askEmail(" ann.lee+book@gmail.com ") === "ann.lee+book@gmail.com");
check("the mail link carries one address and encoded words", mailtoLink("ann+x@gmail.com", "Would you review A&B?", "Hi\nthere & bye") === "mailto:ann%2Bx@gmail.com?subject=Would%20you%20review%20A%26B%3F&body=Hi%0Athere%20%26%20bye");
check("phones are digits only, and words or too few digits give no text button", askPhone("+1 (555) 010-1111") === "+15550101111" && askPhone("555.010.1111") === "5550101111" && ["12345", "call me", "", undefined, "1".repeat(20)].every((v) => askPhone(v) === "") && smsLink("555 010 1111", "a & b") === "sms:5550101111?&body=a%20%26%20b");

// ---- reading the database answer
const state = reviewAsksFromRow({ available: true, review_url: url, business_name: "Ask Shop", asked_last_30_days: 2, people: [{ appointment_id: "a1", name: "Ann", email: "bad", phone: "5550101111", service_name: "Haircut", ended_at: "2026-12-20T02:00:00Z", timezone: "America/Los_Angeles" }, null, {}], recent: [{ appointment_id: "r1", name: null, outcome: "left_out", reason: "unhappy" }] });
check("rows are cleaned, and junk rows and unknown reasons are dropped", state.people.length === 1 && state.people[0].email === "" && state.recent[0].name === "Customer" && state.recent[0].reason === null && state.askedLast30Days === 2);
check("a missing or odd answer is 'not available', never a crash", [null, 5, [], "x", {}].every((v) => reviewAsksFromRow(v).available === false && reviewAsksFromRow(v).people.length === 0) && reviewAsksFromRow({ available: true, review_url: "javascript:alert(1)" }).reviewUrl === "");
check("the visit day is shown in the business's own time zone", visitLabel(state.people[0]) === "Haircut, Sat, Dec 19" && visitLabel({ endedAt: "x", serviceName: "", timezone: "UTC" }) === "Past appointment" && visitLabel({ endedAt: "2026-12-20T02:00:00Z", serviceName: "", timezone: "Not/AZone" }) === "Sun, Dec 20");
check("history lines are plain words", recentLabel({ outcome: "asked", channel: "text", reason: null }) === "Asked by text" && recentLabel({ outcome: "left_out", channel: null, reason: "no_show" }) === "Left out: did not show up");
check("database errors never leak raw text", !/relation|constraint/.test(friendlyAskError('null value violates constraint "x"')) && /Reload/.test(friendlyAskError("That customer was not found.")));

// ---- off by default, nothing sent
const config = read("src/lib/reviewAsksConfig.ts");
const page = read("src/pages/ClientReviews.tsx");
check("the switch is off, and the page without it reads nothing extra", /export const reviewAsksApi: ReviewAsksApi \| null = null;/.test(config) && /asks = null/.test(page) && /\{asks \? <ReviewAsks api=\{asks\}/.test(page));
check("the screen sends nothing itself: no network, no database call, no raw HTML", !/fetch\(|\.rpc\(|functions\.invoke|dangerouslySetInnerHTML/.test(screen + read("src/lib/reviewAsks.ts")) && /Nothing is sent for you/.test(screen));
check("opening the text or mail app does not count as asked until the client says so", /onClick=\{\(\) => setOpened\(\{ id, channel: "text" \}\)\}/.test(screen) && /Yes, I sent it/.test(screen));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll review ask checks passed (offline).");
process.exit(failures ? 1 : 0);
