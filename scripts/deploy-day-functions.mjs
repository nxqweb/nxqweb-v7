// "Did any Edge function change since the last functions deploy?" for the deploy-day preflight (npm run preflight). Pure given a `run(command, args)` that returns { status, stdout }.
// The answer has THREE states, not two: "none", "changed", and "unknown". "Unknown" matters: in a shallow clone the last-deploy commit may not exist, and git then prints an error
// and NOTHING on stdout. Treating that as "nothing changed" (what the script did before 2026-12-03) would tell the owner deploy_functions can be skipped when it cannot be checked.
export function functionsChangedSince(base, run) {
  const known = run("git", ["cat-file", "-e", `${base}^{commit}`]);
  if (known.status !== 0) {
    return { state: "unknown", commits: [], reason: `the last functions deploy commit (${base}) is not in this clone. This is usually a shallow clone: run \`git fetch --unshallow origin <branch>\` and try again.` };
  }
  const log = run("git", ["log", `${base}..HEAD`, "--format=%h %s", "--", "supabase/functions"]);
  if (log.status !== 0) return { state: "unknown", commits: [], reason: "git could not list the commits since the last functions deploy." };
  const commits = String(log.stdout || "").trim().split("\n").filter(Boolean);
  return { state: commits.length ? "changed" : "none", commits, reason: "" };
}
