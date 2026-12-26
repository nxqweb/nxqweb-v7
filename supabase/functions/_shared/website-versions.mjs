// "Go back to this version": the versions of one website that Netlify still keeps, and putting one of them back online. Nothing is built, so it costs nothing and takes seconds.
// Netlify deletes old versions after a while (30 days on the free plan, 90 on paid ones); the code itself stays in the site's private GitHub repository.
export const WENT_BACK = "website_version_went_back";
const text = (value) => typeof value === "string" ? value.trim() : "";
const isCommit = (value) => /^[0-9a-f]{40}$/.test(text(value));

// Only finished versions that were made for the live site: a preview was never meant for visitors.
export function liveVersions(deploys, liveId) {
  return (Array.isArray(deploys) ? deploys : [])
    .filter((deploy) => deploy && /^[0-9a-f]{24}$/.test(text(deploy.id)) && deploy.state === "ready" && deploy.context === "production" && !text(deploy.error_message))
    .map((deploy) => ({ id: deploy.id, made_at: text(deploy.created_at) || null, went_live_at: text(deploy.published_at) || null, commit: isCommit(deploy.commit_ref) ? deploy.commit_ref : null,
      look: /^https:\/\/[a-z0-9.-]+\.netlify\.app\/?$/.test(text(deploy.deploy_ssl_url)) ? deploy.deploy_ssl_url : null, live: deploy.id === liveId }))
    .sort((a, b) => String(b.made_at).localeCompare(String(a.made_at)));
}

// `ask(path, method)` talks to Netlify and answers { ok, status, body }.
export async function readVersions(ask, siteId) {
  const site = `/sites/${encodeURIComponent(siteId)}`;
  const [about, deploys] = await Promise.all([ask(site, "GET"), ask(`${site}/deploys?per_page=100`, "GET")]);
  if (!about.ok || !deploys.ok) return { problem: `Netlify did not answer (${about.ok ? deploys.status : about.status}). Nothing was changed.` };
  return { versions: liveVersions(deploys.body, text(about.body?.published_deploy?.id)) };
}

export async function goBack(ask, siteId, deployId) {
  const before = await readVersions(ask, siteId);
  if (before.problem) return before;
  const wanted = before.versions.find((version) => version.id === deployId);
  if (!wanted) return { problem: "That version is not there anymore. Reload the list. Nothing was changed." };
  if (wanted.live) return { problem: "That version is already live. Nothing was changed." };
  const put = await ask(`/sites/${encodeURIComponent(siteId)}/deploys/${encodeURIComponent(deployId)}/restore`, "POST");
  if (!put.ok) return { problem: `Netlify refused to put that version back (${put.status}). Reload the list to see what is live.` };
  const after = await ask(`/sites/${encodeURIComponent(siteId)}`, "GET");
  return { version: wanted, from: before.versions.find((version) => version.live) ?? null, sure: after.ok && text(after.body?.published_deploy?.id) === deployId };
}
