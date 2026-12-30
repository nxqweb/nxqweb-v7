// What a GitHub key may open, sent when the key is asked for. A key without a repository list opens EVERY client's website, so the builders always name the one they work on:
// a bug or a break-in during one client's build then cannot reach another client's site. Left as they are: the two functions that create new repositories, because a
// repository that does not exist yet cannot be named.
export function oneSiteKey(repository, access) {
  const name = String(repository ?? "").trim();
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) throw new Error("A GitHub key needs exactly one repository.");
  if (access !== "read" && access !== "write") throw new Error("A GitHub key is for reading or for writing.");
  return JSON.stringify({ repositories: [name], permissions: { contents: access, metadata: "read" } });
}
// Opens public repositories only. For our own public code when the GitHub app was not given that repository.
export const PUBLIC_ONLY_KEY = JSON.stringify({ permissions: { metadata: "read" } });
