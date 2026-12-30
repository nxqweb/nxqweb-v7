// The hosted database refuses an UPDATE or DELETE without a WHERE for every request that comes in through the website or a server function (the "safeupdate" rule on the door
// role), also deep inside our own functions. A plain Postgres does not have that rule, so this reads the SQL text instead.

// Blanks out comments and quoted text, keeping every position, so words inside them can't be mistaken for SQL.
function blank(sql) {
  return sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, (found) => found.replace(/[^\n]/g, found[0] === "'" ? "x" : " "));
}

// Every UPDATE ... SET and DELETE FROM in a function's body that names no rows. A WHERE only counts at the same level, not inside a sub-select further down.
export function changesWithoutWhere(body) {
  const sql = blank(body); const found = [];
  const start = /\bupdate\s+(?:only\s+)?[a-z_%][\w."%]*(?:\s+(?:as\s+)?(?!set\b)[a-z_]\w*)?\s+set\b|\bdelete\s+from\b/gi;
  for (const match of sql.matchAll(start)) {
    if (/\bdo\s+$/i.test(sql.slice(0, match.index))) continue; // "on conflict do update set" has its row already
    let depth = 0; let end = match.index + match[0].length; const from = end;
    let level = "";
    for (; end < sql.length; end += 1) {
      const letter = sql[end];
      if (letter === "(") depth += 1; else if (letter === ")") { depth -= 1; if (depth < 0) break; } else if (letter === ";" && depth === 0) break;
      level += depth === 0 ? letter : " ";
    }
    if (!/\bwhere\b/i.test(level)) found.push({ position: match.index, text: body.slice(match.index, Math.min(end, from + 120)).replace(/\s+/g, " ").trim() });
  }
  return found;
}

// The same for SQL that a function puts together as text ("execute format('delete from ...')"): the quoted text is read as SQL of its own.
export function builtWithoutWhere(body) {
  const uncommented = body.replace(/'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?\*\//g, (found) => (found[0] === "'" ? found : " "));
  return [...uncommented.matchAll(/\bexecute\b([^;]*(?:'(?:[^']|'')*'[^;]*)*);/gi)].flatMap(([, rest]) => {
    const text = [...rest.matchAll(/'((?:[^']|'')*)'/g)].map((part) => part[1].replace(/''/g, "'")).join(" ");
    return changesWithoutWhere(text);
  });
}

// The functions a migration file defines: name and body.
export function functionsIn(sql) {
  return [...sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\([\s\S]*?\bas\s+(\$\w*\$)([\s\S]*?)\2/gi)].map(([, name, , body]) => ({ name: name.replace(/"/g, "").replace(/^public\./, ""), body }));
}
