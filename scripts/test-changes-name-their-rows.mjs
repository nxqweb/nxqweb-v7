// Offline test: no database function changes or deletes rows without saying which ones. The hosted database refuses that for every request from the website
// ("UPDATE requires a WHERE clause"), a plain test database does not. The full-schema test does the same for the functions as they really are after every migration.
import fs from "node:fs";
import { builtWithoutWhere, changesWithoutWhere, functionsIn } from "./lib/changes-without-where.mjs";

let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok || !detail ? "" : `\n      ${detail}`}`); if (!ok) failures += 1; };
const count = (sql) => changesWithoutWhere(sql).length;

// The reader itself
check("it finds an update and a delete without a WHERE", count("begin update public.a set x = 1; delete from public.a; end;") === 2);
check("it finds one that has a WHERE only further down", count("update public.a set x = (select y from b where b.id = 1);") === 1);
check("it finds one inside WITH, and one with a short name", count("with gone as (delete from public.a returning id) select 1 from b where true; update public.a t set x = 1;") === 2);
check("words in comments and in quoted text do not count", count("-- update a set x = 1;\nraise exception 'delete from here; it''s fine'; update a set note = 'no; where' where id = 1;") === 0);
check("a word WHERE in quoted text does not save it", count("update a set note = 'where';") === 1);
check("a normal change, an upsert, a row lock and a trigger are fine", count("update a set x = 1 from b where a.id = b.id; insert into a values (1) on conflict (id) do update set x = 2; select 1 from a for update; delete from a using b where a.id = b.id;") === 0);
check("SQL put together as text is read too", builtWithoutWhere("execute format('delete from %I', t); execute format('update %I set x = 1 where id = $1', t) using y;").length === 1);

// The newest version of every function, first as the migrations leave it, then with the drafts on top
const read = (dir) => fs.readdirSync(dir).filter((file) => file.endsWith(".sql") && !file.endsWith(".test.sql")).sort().map((file) => ({ file, sql: fs.readFileSync(`${dir}/${file}`, "utf8") }));
const newest = new Map();
const add = (files) => { for (const { file, sql } of files) for (const { name, body } of functionsIn(sql)) newest.set(name, { file, body }); };
const wrong = () => [...newest].flatMap(([name, { file, body }]) => [...changesWithoutWhere(body), ...builtWithoutWhere(body)].map((found) => `${file}: ${name}: ${found.text}`));
add(read("supabase/migrations"));
const live = newest.size; const drafts = read("docs/drafts/migrations");
const fixedByDraft = new Set(drafts.flatMap(({ sql }) => functionsIn(sql).map(({ name }) => name)));
const liveWrong = wrong().filter((line) => !fixedByDraft.has(line.split(": ")[1]));
check(`the ${live} functions in the migrations all name their rows (or a waiting draft fixes them)`, live > 500 && liveWrong.length === 0, liveWrong.join("\n      "));
add(drafts);
check("with the drafts on top there is none left", wrong().length === 0, wrong().join("\n      "));

// The pages and server functions that talk to tables directly
const code = ["src", "supabase/functions", "docs/drafts/functions"].flatMap((dir) => fs.readdirSync(dir, { recursive: true }).filter((file) => /\.(ts|tsx|mjs)$/.test(file)).map((file) => `${dir}/${file}`));
const loose = code.flatMap((file) => [...fs.readFileSync(file, "utf8").matchAll(/\.from\(\s*["'`][\w-]+["'`]\s*\)\s*\.(?:update|delete)\(/g)].flatMap((match) => {
  const text = fs.readFileSync(file, "utf8").slice(match.index, match.index + 1500); const statement = text.split(/;\s*\n|\n\s*\n/)[0];
  return /\.(?:eq|in|match|is|lt|lte|gt|gte|neq|filter|or|not)\(/.test(statement) ? [] : [`${file}: ${statement.slice(0, 120).replace(/\s+/g, " ")}`];
}));
check("no page or server function changes a whole table", loose.length === 0, loose.join("\n      "));

if (failures) { console.log(`\n${failures} check(s) FAILED`); process.exit(1); }
console.log("\nAll checks passed.");
