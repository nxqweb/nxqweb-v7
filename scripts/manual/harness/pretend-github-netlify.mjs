// A pretend GitHub and a pretend Netlify in memory, with only the calls our server functions make. Used by local-stack.mjs, so a website can go from the client's answers to a page
// you can open, without any account. It copies the rules that matter (a branch only moves forward, a private copy, a deploy belongs to one commit) and nothing else.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const id = () => crypto.randomBytes(20).toString("hex");
const blobSha = (data) => crypto.createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");

export function pretendCompany({ sourceRepo, sourceFolder }) {
  const repos = new Map(); const sites = new Map(); const trees = new Map();
  const commit = (repo, files, parents) => { const sha = id(); repo.commits.set(sha, { files, parents, tree: id() }); trees.set(repo.commits.get(sha).tree, files); return sha; };
  // A new copy starts with the files of the first template, like the real template repository does (it has the shared files the builder doesn't copy, such as a11y.css).
  const templateFiles = () => { const root = path.resolve(sourceFolder, "templates/business-v1"); return new Map(fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => [entry.name, fs.readFileSync(path.join(root, entry.name))])); };
  const make = (full) => { const repo = { full, commits: new Map(), branches: new Map() }; repo.branches.set("main", commit(repo, templateFiles(), [])); repos.set(full, repo); return repo; };
  const before = (repo, old, next) => { for (let queue = [next]; queue.length;) { const at = queue.pop(); if (at === old) return true; queue.push(...(repo.commits.get(at)?.parents || [])); } return false; };
  const no = (status, message = "Not Found") => [status, { message }];

  function github(method, where, query, body) {
    if (/^\/app\/installations\/\d+\/access_tokens$/.test(where)) return [201, { token: "pretend-installation-token" }];
    let match = where.match(/^\/repos\/([^/]+\/[^/]+)\/generate$/);
    if (match) { const full = `${body.owner}/${body.name}`; if (repos.has(full)) return no(422, "Name already exists on this account"); make(full); return [201, repoOut(full)]; }
    match = where.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/); if (!match) return no(404);
    const [, full, rest = ""] = match;
    if (full === sourceRepo && rest.startsWith("/contents/")) { // our own templates, read from this folder
      const file = path.resolve(sourceFolder, decodeURIComponent(rest.slice(10))); if (!file.startsWith(path.resolve(sourceFolder)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return no(404);
      const data = fs.readFileSync(file); return [200, { type: "file", sha: blobSha(data), content: data.toString("base64") }];
    }
    const repo = repos.get(full); if (!repo) return no(404);
    if (!rest) return [200, repoOut(full)];
    const branchHead = (name) => repo.branches.get(name);
    if ((match = rest.match(/^\/branches\/(.+)$/))) { const sha = branchHead(decodeURIComponent(match[1])); return sha ? [200, { name: decodeURIComponent(match[1]), commit: { sha } }] : no(404); }
    if ((match = rest.match(/^\/git\/ref\/heads\/(.+)$/))) { const sha = branchHead(decodeURIComponent(match[1])); return sha ? [200, { object: { sha } }] : no(404); }
    if (rest === "/git/refs" && method === "POST") { const name = body.ref.replace("refs/heads/", ""); if (repo.branches.has(name)) return no(422, "Reference already exists"); if (!repo.commits.has(body.sha)) return no(422, "Object does not exist"); repo.branches.set(name, body.sha); return [201, { object: { sha: body.sha } }]; }
    if ((match = rest.match(/^\/git\/refs\/heads\/(.+)$/)) && method === "PATCH") { const name = decodeURIComponent(match[1]); if (!repo.commits.has(body.sha)) return no(422, "Object does not exist"); if (!body.force && !before(repo, branchHead(name), body.sha)) return no(422, "Update is not a fast forward"); repo.branches.set(name, body.sha); return [200, { object: { sha: body.sha } }]; }
    if ((match = rest.match(/^\/compare\/(.+?)\.\.\.(.+)$/))) { const [from, to] = [branchHead(decodeURIComponent(match[1])), branchHead(decodeURIComponent(match[2]))]; if (!from || !to) return no(404); return [200, { status: from === to ? "identical" : before(repo, from, to) ? "ahead" : before(repo, to, from) ? "behind" : "diverged" }]; }
    if ((match = rest.match(/^\/git\/commits\/(\w+)$/))) { const found = repo.commits.get(match[1]); return found ? [200, { sha: match[1], tree: { sha: found.tree } }] : no(404); }
    if ((match = rest.match(/^\/git\/trees\/(\w+)$/))) { const files = trees.get(match[1]); return files ? [200, { truncated: false, tree: [...files].map(([name, data]) => ({ path: name, type: "blob", sha: blobSha(data) })) }] : no(404); }
    if (rest === "/git/trees" && method === "POST") { const files = new Map(trees.get(body.base_tree)); for (const item of body.tree) { if (item.sha === null) files.delete(item.path); else files.set(item.path, Buffer.from(item.content)); } const sha = id(); trees.set(sha, files); return [201, { sha }]; }
    if (rest === "/git/commits" && method === "POST") { const sha = id(); repo.commits.set(sha, { files: trees.get(body.tree), parents: body.parents, tree: body.tree }); return [201, { sha }]; }
    if (rest.startsWith("/contents/")) {
      const name = decodeURIComponent(rest.slice(10)); const branch = method === "GET" ? query.get("ref") || "main" : body.branch; const head = branchHead(branch); if (!head) return no(404); const files = repo.commits.get(head).files;
      if (method === "GET") { const data = files.get(name); if (data) return [200, { type: "file", name: path.basename(name), sha: blobSha(data), content: data.toString("base64") }]; const inside = [...files].filter(([file]) => file.startsWith(`${name}/`)); return inside.length ? [200, inside.map(([file, bytes]) => ({ type: "file", name: file.slice(name.length + 1), sha: blobSha(bytes) }))] : no(404); }
      if (files.has(name) && body.sha !== blobSha(files.get(name))) return no(409, `${name} does not match`);
      const next = new Map(files); if (method === "DELETE") next.delete(name); else next.set(name, Buffer.from(body.content, "base64"));
      const sha = commit(repo, next, [head]); repo.branches.set(branch, sha); return [200, { commit: { sha }, content: method === "DELETE" ? null : { sha: blobSha(next.get(name)) } }];
    }
    return no(404, `the pretend GitHub has no ${method} ${rest}`);
  }
  const repoOut = (full) => ({ id: 1, full_name: full, name: full.split("/")[1], owner: { login: full.split("/")[0] }, private: true, default_branch: "main", html_url: `https://github.com/${full}`, clone_url: `https://github.com/${full}.git` });

  const siteOut = (site) => ({ id: site.id, name: site.name, account_id: "account-1", ssl_url: `https://${site.domain || `${site.name}.netlify.app`}`, url: `https://${site.domain || `${site.name}.netlify.app`}`, default_domain: `${site.name}.netlify.app`, custom_domain: site.domain || null, domain_aliases: site.aliases || [], ssl: Boolean(site.domain), build_settings: site.build });
  function netlify(method, where, query, body) {
    const rest = where.replace(/^\/api\/v1/, "");
    if (rest === "/sites" && method === "GET") return [200, [...sites.values()].filter((site) => site.name === query.get("name")).map(siteOut)];
    if (rest === "/sites" && method === "POST") { const site = { id: crypto.randomUUID(), name: body.name, build: { ...body.repo }, env: new Map(), deploys: [], domain: "" }; sites.set(site.id, site); return [201, siteOut(site)]; }
    const env = rest.match(/^\/accounts\/[^/]+\/env(?:\/(.+))?$/);
    if (env) { const site = sites.get(query.get("site_id")); if (!site) return no(404); if (method === "GET") return [200, [...site.env].map(([key]) => ({ key }))]; for (const item of Array.isArray(body) ? body : [body]) site.env.set(item.key, item.values[0].value); return [200, {}]; }
    if (rest.startsWith("/builds/")) { const deploy = [...sites.values()].flatMap((site) => site.deploys).find((one) => one.build_id === rest.slice(8)); return deploy ? [200, { id: deploy.build_id, deploy_id: deploy.id, sha: deploy.commit_ref, done: true, error: "" }] : no(404); }
    const match = rest.match(/^\/sites\/([^/]+)(\/.*)?$/); const site = match && [...sites.values()].find((item) => item.id === decodeURIComponent(match[1])); if (!site) return no(404); const part = match[2] || "";
    if (!part && method === "GET") return [200, siteOut(site)];
    if (!part) { if (body.build_settings) Object.assign(site.build, body.build_settings); if ("custom_domain" in body) site.domain = body.custom_domain; if (body.domain_aliases) site.aliases = body.domain_aliases; return [200, siteOut(site)]; }
    if (part === "/builds") {
      const branch = query.get("branch") || "main"; const repo = repos.get(site.build.repo_path); const sha = repo?.branches.get(branch); if (!sha) return no(422, "no such branch"); if (site.build.stop_builds) return no(422, "Builds are stopped");
      const deploy = { id: id().slice(0, 24), state: "ready", branch, context: branch === "main" ? "production" : "branch-deploy", commit_ref: sha, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), files: repo.commits.get(sha).files, site_id: site.id };
      Object.assign(deploy, { deploy_ssl_url: `https://${deploy.id}--${site.name}.netlify.app`, ssl_url: siteOut(site).ssl_url, url: siteOut(site).url }); site.deploys.unshift(deploy); if (branch === "main") site.live = deploy; deploy.build_id = id().slice(0, 24); return [200, { id: deploy.build_id, deploy_id: deploy.id }];
    }
    if (part === "/deploys") return [200, site.deploys.map(({ files, ...deploy }) => ({ ...deploy, file_count: files.size }))];
    const one = part.match(/^\/deploys\/([^/]+)(\/restore)?$/), chosen = one && site.deploys.find((deploy) => deploy.id === one[1]);
    if (chosen) { if (one[2]) { site.live = chosen; chosen.published_at = new Date().toISOString(); } const { files, ...rest } = chosen; return [200, { ...rest, file_count: files.size }]; }
    if (part === "/ssl") return [200, { state: "issued" }];
    return no(404, `the pretend Netlify has no ${method} ${part}`);
  }
  // One page of a client's website, the way a visitor gets it: the live version, or one deploy ("<deploy>--<name>.netlify.app").
  function page(host, where) {
    const [first, second] = host.replace(/\.netlify\.app$/, "").split("--"); const site = [...sites.values()].find((item) => item.domain === host || item.name === (second || first)); if (!site) return null;
    const deploy = second ? site.deploys.find((item) => item.id === first) : site.live; if (!deploy) return null;
    const name = decodeURIComponent(where).replace(/^\//, ""); for (const file of [name, `${name}.html`, `${name.replace(/\/$/, "")}/index.html`, name === "" ? "index.html" : ""]) if (file && deploy.files.has(file)) return { file, data: deploy.files.get(file) };
    return { file: "404.html", data: deploy.files.get("404.html") || Buffer.from("not found"), missing: true };
  }
  return { github, netlify, page, sites, repos };
}
