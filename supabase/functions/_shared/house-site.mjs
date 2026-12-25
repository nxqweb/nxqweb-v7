// The company's own website, watched like a client's (docs/drafts/migrations/57_house_site.sql). Pure functions: no network, no environment.
// A client site publishes everything on its main branch, so "live version = newest code" is the right question there. The company's own code is usually ahead of what is
// published, so for that one site the question is: is the live version still in the saved history, so we could go back to it?
const COMMIT = /^[0-9a-f]{40}$/;

// The site's own /version.json (written by vite.config.ts). A site published before that file existed answers with its home page instead, which is simply "not known".
export function liveCommit(text) {
  try {
    const commit = JSON.parse(String(text ?? ""))?.commit;
    return typeof commit === "string" && COMMIT.test(commit) ? commit : null;
  } catch {
    return null;
  }
}

// `comparison` is GitHub's word for the branch seen from the live version: "identical" or "ahead" mean the live version is part of the branch.
export function houseBackupResult({ branch, live, head, comparison }) {
  const saved = Boolean(live) && (comparison === "identical" || comparison === "ahead");
  return {
    healthy: saved,
    repository_verified: true,
    production_branch: branch,
    expected_commit: live || null,
    actual_commit: head,
    exact_commit_match: live ? live === head : null,
    live_version_in_history: saved,
  };
}
