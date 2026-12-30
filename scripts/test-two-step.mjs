// Two-step login on the server side: a session that skipped the code counts as not signed in, and no function that acts for a person forgets to ask. No network.
import fs from "node:fs";
import { sessionLevel, withTwoStep } from "../supabase/functions/_shared/two-step.ts";
import { backupLine } from "../src/lib/backupStatus.ts";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : ` - ${detail}`}`); if (!ok) failures += 1; };
const token = (body) => `Bearer x.${Buffer.from(JSON.stringify(body)).toString("base64url")}.y`;
const ask = async (level, factors, error = null) => (await withTwoStep(new Request("https://x.test", { headers: level === null ? {} : { Authorization: token({ sub: "\u82b1\u5e97??>>", aal: level }) } }), Promise.resolve({ data: { user: error ? null : { id: "u", factors } }, error })));

check("the level is read from the token, odd letters included", sessionLevel(token({ name: "\u00fc\u00df?>~", aal: "aal2" })) === "aal2" && sessionLevel("Bearer nonsense") === "" && sessionLevel(null) === "");
check("an account without a second step works as before", (await ask("aal1", undefined)).data.user?.id === "u" && (await ask("aal1", [])).data.user?.id === "u");
check("a second step that was never finished asks nothing", (await ask("aal1", [{ status: "unverified" }])).data.user?.id === "u");
check("password only, with a second step set up: not signed in", (await ask("aal1", [{ status: "verified" }])).data.user === null && Boolean((await ask("aal1", [{ status: "verified" }])).error) && (await ask(null, [{ status: "verified" }])).data.user === null);
check("password and code: signed in", (await ask("aal2", [{ status: "verified" }])).data.user?.id === "u");
check("a refused token stays refused", (await ask("aal2", undefined, new Error("bad"))).data.user === null);
const forgot = fs.readdirSync("supabase/functions").filter((name) => fs.existsSync(`supabase/functions/${name}/index.ts`)).filter((name) => {
  const source = fs.readFileSync(`supabase/functions/${name}/index.ts`, "utf8");
  return [...source.matchAll(/auth\.getUser\(/g)].length !== [...source.matchAll(/withTwoStep\(\w+, \w+\.auth\.getUser\(/g)].length;
});
check("every function that asks who is signed in also asks for the second step", forgot.length === 0, forgot.join(", "));

const now = new Date("2026-12-25T12:00:00Z"); const beat = (hours, extra = {}) => ({ status: "healthy", last_success_at: new Date(now - hours * 3_600_000).toISOString(), last_error: null, metadata: null, ...extra });
check("the backup line is honest: off, unknown, fresh, late, never worked", backupLine(null, now).tone === "waiting" && /no automatic backup/.test(backupLine(null, now).text) && /could not be read/.test(backupLine(undefined, now).text) && backupLine(beat(5), now).tone === "good" && backupLine(beat(30), now).tone === "bad" && backupLine(beat(0, { last_success_at: null }), now).tone === "bad");

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll two-step login checks passed.");
process.exit(failures ? 1 : 0);
