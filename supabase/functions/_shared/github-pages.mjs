// Saves a set of pages to a client's website branch in ONE step: new and changed pages are written, old pages of the same kinds are removed, everything else stays. Nothing changed: nothing is written.
// A company with 100 locations would otherwise need hundreds of calls, one or two per page. Uses GitHub's git data API (trees, commits). The caller gives `call`, so this file knows no key and no network.
const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
// The name git gives a file with this content, so an unchanged page is recognised without reading it.
export async function blobName(text) {
  const content = new TextEncoder().encode(text);
  const head = new TextEncoder().encode(`blob ${content.length}\0`);
  const all = new Uint8Array(head.length + content.length);
  all.set(head); all.set(content, head.length);
  return hex(await crypto.subtle.digest("SHA-1", all));
}

// files: { "town/chico/index.html": "<!doctype html>..." }. owned: a pattern that matches only paths this kind of page may use; a file outside it is never written or removed.
// call(method, path, body) -> parsed answer, throws when GitHub says no. before(): the last check right before something is written.
// Returns { commit: "" when nothing changed, written: [paths], removed: [paths], paths: every file on the branch afterwards }.
export async function savePages({ call, repository, branch, files, owned, message, before = async () => {} }) {
  // The two kinds of working branches we make: "nxq/client-...-build" for a website (named by the database, migration 245) and "safe/..." for the search refresh. Never the live one.
  if (!/^(nxq|safe)\/./.test(branch)) throw new Error("Pages are only written to a safe branch.");
  if (Object.keys(files).some((path) => !owned.test(path))) throw new Error("A page has a path outside its own folder.");
  const root = `/repos/${repository}/git`;
  const head = (await call("GET", `${root}/ref/heads/${branch.split("/").map(encodeURIComponent).join("/")}`))?.object?.sha;
  const base = head ? (await call("GET", `${root}/commits/${head}`))?.tree?.sha : "";
  if (!base) throw new Error("The website branch could not be read.");
  const tree = await call("GET", `${root}/trees/${base}?recursive=1`);
  // Half a list would make old pages look gone and new ones look missing.
  if (!Array.isArray(tree?.tree) || tree.truncated) throw new Error("The website's list of files could not be read completely.");
  const now = new Map(tree.tree.filter((entry) => entry.type === "blob").map((entry) => [entry.path, entry.sha]));
  const written = [];
  for (const [path, content] of Object.entries(files)) if (now.get(path) !== await blobName(content)) written.push(path);
  const removed = [...now.keys()].filter((path) => owned.test(path) && !Object.hasOwn(files, path));
  const paths = [...new Set([...now.keys(), ...written])].filter((path) => !removed.includes(path));
  if (!written.length && !removed.length) return { commit: "", written, removed, paths };
  await before();
  const next = await call("POST", `${root}/trees`, { base_tree: base, tree: [
    ...written.map((path) => ({ path, mode: "100644", type: "blob", content: files[path] })),
    ...removed.map((path) => ({ path, mode: "100644", type: "blob", sha: null })),
  ] });
  const commit = await call("POST", `${root}/commits`, { message, tree: next.sha, parents: [head] });
  await call("PATCH", `${root}/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`, { sha: commit.sha, force: false });
  return { commit: commit.sha, written, removed, paths };
}
