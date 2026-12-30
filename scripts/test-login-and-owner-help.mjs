// Offline test: getting in (return to your page, email links that explain themselves, plain reasons, "send it again") and the owner's approvals and chat.
import fs, { readFileSync } from "node:fs";
import path from "node:path";
import { readAuthLink } from "../src/lib/authLinkNote.ts";
import { rememberPage, safeReturnPage, takeReturnPage } from "../src/lib/returnPage.ts";
import { authReason } from "../src/lib/authMessages.ts";
import { loadApprovals, loadClientsById, messageSender, missingClientIds } from "../src/lib/ownerApprovals.ts";

const read = (file) => readFileSync(path.resolve(file), "utf8");
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}`); if (!ok) failures += 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- back to the page they were on
const box = () => { const m = new Map(); return { setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k) }; };
const trip = (pathname, search, area) => { const s = box(); rememberPage({ pathname, search }, s); return takeReturnPage(area, s); };
check("a client comes back to the page they were on", trip("/client/commerce/orders", "?page=2", "client") === "/client/commerce/orders?page=2");
check("each login lands only in its own area", trip("/owner/billing", "", "client") === "/client" && trip("/client/settings", "", "owner") === "/owner" && trip("/ownership", "", "owner") === "/owner");
check("public pages and the login page are never remembered", trip("/portal/login", "", "client") === "/client" && trip("/", "", "client") === "/client" && trip("/store/x", "", "client") === "/client");
check("nothing but our own portal paths is ever followed", ["//evil.example", "https://evil.example/client", "/client//evil.example", "/client/../owner", "javascript:alert(1)", "/client?x=<script>", "/client\\evil", null, 7, `/client/${"a".repeat(400)}`].every((v) => ["/client"].includes(safeReturnPage(v, "client"))));
check("it is used once", (() => { const s = box(); rememberPage({ pathname: "/client/files", search: "" }, s); takeReturnPage("client", s); return takeReturnPage("client", s) === "/client"; })());
check("a browser without storage still logs in", takeReturnPage("owner", null) === "/owner" && takeReturnPage("owner", { getItem() { throw new Error("no"); }, removeItem() {} }) === "/owner");
const login = read("src/pages/PortalLogin.tsx");
check("the login page uses it for both kinds of login", login.includes('takeReturnPage("owner")') && login.includes('takeReturnPage("client")') && read("src/main.tsx").includes("rememberPage(window.location)"));

// ---- email links
check("an old link says so", readAuthLink("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid", "") === "expired" && readAuthLink("", "?error_code=otp_expired") === "expired");
check("another broken link says it did not work", readAuthLink("#error=server_error", "") === "failed");
check("a confirmed email says it worked", readAuthLink("#access_token=a&type=signup", "") === "confirmed" && readAuthLink("#access_token=a&type=recovery", "") === "" && readAuthLink("", "") === "" && readAuthLink("#pricing", "?ref=ABC") === "");
check("a new email address says how far it is: one yes of two, or in place", readAuthLink("#message=Confirmation+link+accepted.+Please+proceed+to+confirm+link+sent+to+the+other+email", "") === "halfway" && readAuthLink("#access_token=a&type=email_change", "") === "changed" && readAuthLink("#message=hello", "") === "");
check("those links open a page that says so, and a refused change says why", (() => { const s = read("src/pages/ClientSettings.tsx"); return /updateUser\(\{ email: cleanEmail \}, \{ emailRedirectTo: `\$\{window\.location\.origin\}\/portal\/login` \}\)/.test(s) && s.match(/authReason\(result\.error/g).length === 2 && ["email-halfway", "email-changed"].every((id) => login.includes(id)); })());
check("the link in the first email opens the portal without asking for the password again, and still asks for the second step", /if \(authLinkNote === "confirmed"\) void openAfterConfirming\(\)/.test(login) && /if \(await owesCode\(\)\) setCodeFor\(userId\); else await openPortal\(userId\);/.test(login));
check("the link is read before the sign-in library can clear it", /^import "\.\/authLinkNote";/.test(read("src/lib/supabaseClient.ts")));
check("the check-email page offers another email, and says what to do with an old account, without saying whether one exists", (() => { const p = read("src/pages/CheckEmail.tsx"); return p.includes("<ResendConfirmation") && p.includes("/portal/login") && p.includes("/portal/forgot-password") && read("src/components/ResendConfirmation.tsx").includes("If that account still needs confirming"); })());

// ---- reasons
check("each reason gets its own sentence", new Set(["same_password", "weak_password", "email_address_invalid", "over_email_send_rate_limit", "invalid_credentials", "email_not_confirmed"].map((code) => authReason({ code }, "x"))).size === 6);
check("a leaked password says why", /leaked/.test(authReason({ code: "weak_password", message: "Password is known to be weak and easy to guess (pwned)" }, "x")));
check("anything unknown keeps the general sentence and never shows raw text", authReason({ code: "constructor", message: "db down" }, "Try again.") === "Try again." && authReason(null, "Try again.") === "Try again." && /few minutes/.test(authReason({ status: 429 }, "x")));
check("an address that already has an account is not given away", authReason({ code: "user_already_exists" }, "General.") === "General.");

// ---- owner approvals
const rows = (n, status, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `${status}-${from + i}`, client_id: `c${from + i}`, status, created_at: String(1000 - from - i) }));
const fake = (all) => ({ calls: [], async rpc(_name, a) { this.calls.push(a); let list = all.filter((r) => !a.target_status || r.status === a.target_status).sort((x, y) => Number(y.created_at) - Number(x.created_at)); if (a.target_cursor_id) list = list.slice(list.findIndex((r) => r.id === a.target_cursor_id) + 1); return { data: list.slice(0, a.target_limit), error: null }; } });
const old = { id: "old", client_id: "cx", status: "pending", created_at: "1" };
const loaded = await loadApprovals(fake([...rows(80, "accepted"), old]));
check("an old waiting request is on the list, and first", loaded[0].id === "old" && loaded.length === 51);
check("more than one page of waiting requests is read, without doubles", (() => true)() && await loadApprovals(fake([...rows(70, "pending"), ...rows(5, "denied", 70)])).then((l) => l.length === new Set(l.map((r) => r.id)).size && l.filter((r) => r.status === "pending").length === 70));
check("a refusal is not swallowed", await loadApprovals({ rpc: async () => ({ data: null, error: new Error("Owner access required.") }) }).then(() => false, () => true));
check("only clients that are not loaded yet are fetched, each once", same(missingClientIds([{ client_id: "a" }, { client_id: "b" }, { client_id: "b" }, { client_id: null }], [{ id: "a" }]), ["b"]) && same(await loadClientsById({ from() { throw new Error("no call needed"); } }, []), []));
const owner = read("src/pages/OwnerPortal.tsx");
check("chat bubbles say who wrote them", messageSender("owner", "Acme") === "You" && messageSender("client", "Acme") === "Acme" && messageSender("ai", "Acme") !== "Acme" && messageSender("system", "Acme") !== "Acme" && owner.includes("messageSender(message.sender_type"));
const reply = owner.slice(owner.indexOf("async function sendOwnerReply"), owner.indexOf("async function loadClientMessagePage"));
check("a sent reply shows up at once and cannot be sent twice by a double click", /if \(isSendingReply\) return;/.test(reply) && reply.indexOf("setActionMessage(resultData") < reply.indexOf("loadClientMessagePage(selectedReplyClientId, false)"));
const loader = owner.slice(owner.indexOf("const loadOwnerData = useCallback"), owner.indexOf("async function updateApprovalStatus"));
check("reloading the page data never wipes the 'done' message", !/setActionMessage\(/.test(loader) && !/setMessage\(""\)/.test(read("src/pages/OwnerPlanChanges.tsx").split("async function resolveRequest")[0]));

// ---- small owner pages
const sales = read("src/pages/OwnerSalesPipeline.tsx");
check("a prospect or permission that did not save stays in the form", /if \(!saved\) return;[^\n]*\n\s*setBusinessName\(""\)/.test(sales) && /if \(saved\) setPermissionEvidence\(""\)/.test(sales));
const life = read("src/pages/OwnerClientLifecycle.tsx");
check("Cancel sits in its own section with its own client and note, and a cancelled client can come back", life.indexOf('data-testid="cancel-client"') > life.indexOf("Pause a client") && /gateway!\.cancel\(cancelId, cancelNote\)/.test(life) && /gateway!\.reactivate\(backId, backNote\)/.test(life));
check("the page offers no free month (owner decision 2026-12-24: clients pay from the first month)", !/free (first )?month/i.test(life) && life.includes("Pause a client"));
check("a cancelled client reads that the plan is cancelled", /status === "cancelled"[\s\S]{0,160}Your plan is cancelled/.test(read("src/pages/ClientBillingStatus.tsx")));

// ---- plain words instead of raw database messages, on every owner page
const { plainError } = await import("../src/lib/plainError.ts"); const { warn } = console; console.warn = () => {};
check("raw technical messages become plain ones, our own sentences pass through", ["TypeError: Failed to fetch", "permission denied for table clients", "Edge Function returned a non-2xx status code", 'duplicate key value violates unique constraint "x"', "JWT expired", "UPDATE requires a WHERE clause", "Could not find the function public.x in the schema cache"].every((raw) => plainError(raw) && plainError(raw) !== raw && !/[_"]|function|constraint|JWT|WHERE/.test(plainError(raw))) && plainError("Choose a client first.") === "Choose a client first." && plainError(undefined) === "");
console.warn = warn;
const rawOwnerPages = fs.readdirSync("src/pages").filter((file) => /^Owner.*\.tsx$/.test(file) && fs.readFileSync(`src/pages/${file}`, "utf8").split("\n").some((line) => /set(?:Error|ErrorMessage)\(/.test(line) && /(?<!plainError\()\b(?:\w+Result|result|r)\.error\??\.message/.test(line)));
check("no owner page shows a raw database message", rawOwnerPages.length === 0, rawOwnerPages.join(", "));

// ---- when reading fails: say so, never pretend, and never offer a save that would write over what could not be read
const { caughtWords, publicError } = await import("../src/lib/plainError.ts"); console.warn = () => {};
check("what the database client hands over is a plain object, and its reason is still read", /too long/.test(caughtWords({ code: "57014", message: "canceling statement due to statement timeout" })) && caughtWords(new Error("Choose a client first.")) === "Choose a client first." && [null, undefined, {}, "x"].every((odd) => /went wrong/.test(caughtWords(odd))));
check("a shopper reads our own sentence or a plain one, never a database message", publicError({ code: "P0001", message: "This store is closed." }, "Later.") === "This store is closed." && publicError({ code: "57014", message: "canceling statement" }, "Later.") === "Later." && publicError({ message: "TypeError: Failed to fetch" }, "Later.") === "Later.");
console.warn = warn;
for (const page of ["PublicCommerceCheckout", "PublicCommerceRequest"]) check(`${page} shows no raw message`, !/setError\(result\.error\.message\)/.test(read(`src/pages/${page}.tsx`)));
check("saving the sender waits until the saved one was read", /disabled=\{busy \|\| !read\}/.test(sales) && /setData\(next\); setRead\(true\)/.test(sales));
const booking = read("src/pages/ClientBooking.tsx");
check("'Set up booking' is not offered when the settings could not be read", (booking.match(/loaded && !unread && !ready/g) || []).length === 2 && /setUnread\(true\)/.test(booking));
check("notification choices are not shown, and not saved, when they could not be read", /!pref\.client_id \? <button/.test(read("src/pages/ClientNotificationPreferences.tsx")));
check("a store that could not be read is not called a store without accounts", /if \(status\.error\) \{ setUnread\(true\); return; \}/.test(read("src/pages/PublicShopperAccount.tsx")));
check("asking to restrict my data can not be sent twice by a double click", /if \(!supabase \|\| asking\) return;/.test(read("src/pages/ClientSecurityPrivacy.tsx")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll login and owner help checks passed.");
process.exit(failures ? 1 : 0);
