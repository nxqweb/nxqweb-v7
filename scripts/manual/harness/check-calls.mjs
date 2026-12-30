// Reads every database call in the code (pages, shared helpers, server functions) and asks the local database: does this table, column or function exist, with these names, and may this login use it?
// It found twelve owner functions that could not save since the tables of a launch were closed to logins. Run it with the stack running: node scripts/manual/harness/check-calls.mjs
// It can't see: names put together while running, row rules (who sees which row), and whether the values themselves are accepted. press-everything.mjs is for that.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
const api = process.env.STACK_URL || "http://127.0.0.1:54321";
const sql = async (q) => { const r = await fetch(`${api}/walk/sql`, { method: "POST", body: JSON.stringify({ sql: q }) }); const t = await r.json(); if (!r.ok) throw new Error(t.message); return JSON.parse(t || "null"); };
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(dir, e.name)) : /\.(tsx?|mjs)$/.test(e.name) && !/\.d\.ts$|\.test\./.test(e.name) ? [path.join(dir, e.name)] : []);
const roles = ["anon", "authenticated", "service_role"];
const columns = {}; for (const c of await sql(`select coalesce(json_agg(json_build_object('t', c.relname, 'c', a.attname, ${roles.flatMap((r) => ["select", "insert", "update"].map((p) => `'${r}_${p}', has_column_privilege('${r}', c.oid, a.attnum, '${p}')`)).join(", ")})), '[]') from pg_attribute a join pg_class c on c.oid = a.attrelid where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p') and a.attnum > 0 and not a.attisdropped`)) (columns[c.t] ??= {})[c.c] = c;
const removes = {}; for (const c of await sql(`select json_agg(json_build_object('t', relname, ${roles.map((r) => `'${r}', has_table_privilege('${r}', oid, 'delete')`).join(", ")})) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v','m','p')`)) removes[c.t] = c;
const functions = {}; for (const f of await sql(`select json_agg(json_build_object('n', proname, 'args', coalesce(proargnames[1:pronargs], '{}'), 'must', pronargs - pronargdefaults, ${roles.map((r) => `'${r}', has_function_privilege('${r}', oid, 'execute')`).join(", ")})) from pg_proc where pronamespace = 'public'::regnamespace`)) (functions[f.n] ??= []).push(f);
const drafts = fs.readdirSync("docs/drafts/migrations").filter((f) => /^\d+_.*\.sql$/.test(f) && !/\.test\.sql$/.test(f)).map((f) => [f, fs.readFileSync(`docs/drafts/migrations/${f}`, "utf8")]);
const draftOf = (name) => drafts.find(([, text]) => new RegExp(`\\b${name}\\b`).test(text))?.[0];
const found = new Map(), waiting = new Map(); let calls = 0;
const say = (where, text, name) => { const draft = name && draftOf(name); const list = draft ? waiting : found, line = draft ? `${name} waits for draft ${draft}` : text; list.set(line, [...(list.get(line) ?? []), where]); };
const text = (node) => node && ts.isStringLiteralLike(node) ? node.text : node && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && text(node.left) !== null && text(node.right) !== null ? text(node.left) + text(node.right) : null;
const keysOf = (node, all) => { if (node && ts.isArrayLiteralExpression(node)) node = node.elements[0]; if (!node || !ts.isObjectLiteralExpression(node)) return null; const keys = []; for (const p of node.properties) { if (ts.isSpreadAssignment(p)) { if (all) return null; continue; } if (p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) keys.push(p.name.text); else if (all) return null; } return keys; };
const topLevel = (list) => { const out = []; let depth = 0, word = ""; for (const ch of list) { if (ch === "(") depth += 1; if (ch === ")") depth -= 1; if (ch === "," && depth === 0) { out.push(word); word = ""; } else word += ch; } return [...out, word].map((w) => w.trim()).filter(Boolean); };

for (const file of ["src", "supabase/functions", "docs/drafts/functions"].flatMap(files)) {
  const code = fs.readFileSync(file, "utf8"); if (!/\.(from|rpc)\(/.test(code)) continue;
  const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS), byCaller = new Set();
  (function look(n) { if (ts.isVariableDeclaration(n) && n.initializer && ts.isCallExpression(n.initializer) && n.initializer.expression.getText() === "createClient" && /Authorization/.test(n.initializer.arguments[2]?.getText() ?? "")) byCaller.add(n.name.getText()); ts.forEachChild(n, look); })(tree);
  const rolesFor = (who) => file.startsWith("src") ? ["anon", "authenticated"] : byCaller.has(who) ? ["authenticated"] : ["service_role"];
  (function look(n) {
    ts.forEachChild(n, look);
    if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return;
    const what = n.expression.name.text, name = text(n.arguments[0]); if (!name || !["from", "rpc"].includes(what) || /storage$/.test(n.expression.expression.getText())) return;
    const where = `${file}:${tree.getLineAndCharacterOfPosition(n.arguments[0].getStart()).line + 1}`, who = rolesFor(n.expression.expression.getText()), may = (row, right) => who.some((r) => row[right ? `${r}_${right}` : r]); calls += 1;
    if (what === "rpc") {
      const versions = functions[name]; if (!versions) return say(where, `function ${name} does not exist`, name);
      if (!versions.some((v) => may(v))) return say(where, `function ${name} is closed to ${who.join(" and ")}`, name);
      const given = n.arguments[1] ? keysOf(n.arguments[1], true) : []; if (given && !versions.some((v) => given.every((k) => v.args.includes(k)) && v.args.slice(0, v.must).every((k) => given.includes(k)))) say(where, `function ${name} takes (${versions.map((v) => v.args.join(", ")).join(") or (")}), not (${given.join(", ")})`, given.find((k) => !versions.some((v) => v.args.includes(k))));
      return;
    }
    if (n.arguments.length !== 1) return; const table = columns[name]; if (!table) return say(where, `table ${name} does not exist`, name);
    const need = (list, right) => { for (const c of list) if (!table[c]) say(where, `${name}.${c} does not exist`, c); else if (right && !may(table[c], right)) say(where, `${name}.${c} is closed to ${who.join(" and ")} for ${right}`); };
    for (let step = n; ts.isPropertyAccessExpression(step.parent) && ts.isCallExpression(step.parent.parent); step = step.parent.parent) {
      const act = step.parent.name.text, args = step.parent.parent.arguments, first = text(args[0]);
      if (act === "select" && first) need(topLevel(first).filter((c) => c !== "*" && !c.includes("(")).map((c) => c.split(":").at(-1).split("->")[0].split("::")[0].trim()), "select");
      else if (["eq", "neq", "gt", "gte", "lt", "lte", "is", "in", "like", "ilike", "order", "not", "contains"].includes(act) && first && !first.includes(".")) need([first.split("->")[0]], "select");
      else if (act === "delete") { if (!may(removes[name])) say(where, `${name} is closed to ${who.join(" and ")} for delete`); }
      else if (["insert", "update", "upsert"].includes(act)) { const rights = act === "upsert" ? ["insert", "update"] : [act]; for (const right of rights) { if (!Object.values(table).some((c) => may(c, right))) say(where, `${name} is closed to ${who.join(" and ")} for ${right}`); else need(keysOf(args[0], false) ?? [], right); } }
    }
  })(tree);
}
for (const [line, where] of waiting) console.log(`LATER ${line} (${where.join(", ")})`);
for (const [line, where] of found) console.log(`FAIL  ${line} (${where.join(", ")})`);
console.log(`${calls} database calls read, ${found.size} can't work, ${waiting.size} wait for a draft.`); process.exit(found.size ? 1 : 0);
