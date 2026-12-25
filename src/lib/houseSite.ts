// The owner's "Your own website" card: plain words for what the checks on the company's own site found. Pure rules, no network; the database part is draft 57.
export type HouseCheck = { type: string; ok: boolean; at: string };
export type HouseSite = { watching: boolean; url?: string; checks?: HouseCheck[]; open_problems?: number; saved_versions?: number; last_saved_at?: string | null };
export type LiveVersion = { commit: string; branch: string; repository: string };

const labels: Record<string, [string, string]> = {
  uptime_check: ["Website is up", "Website did not answer"],
  ssl_check: ["Secure lock works", "Secure lock has a problem"],
  security_scan: ["Browser safety rules are on", "Some browser safety rules are missing"],
  broken_link_scan: ["Links on the first page work", "A link on the first page is broken"],
  form_test: ["Forms look right", "A form looks wrong"],
  seo_check: ["Search engines can read it", "Search engines are missing something"],
  backup_check: ["The live version is saved", "The live version was not found in the saved code"],
};

export const houseCheckLines = (checks: HouseCheck[]) => Object.keys(labels).flatMap((type) => {
  const check = checks.find((item) => item.type === type);
  return check ? [{ type, ok: check.ok, at: check.at, text: labels[type][check.ok ? 0 : 1] }] : [];
});

// /version.json of the site this page is on. A copy that was not published by the hosting company has no version.
export function readLiveVersion(text: string): LiveVersion | null {
  try {
    const { commit, branch, repository } = JSON.parse(text) as Partial<LiveVersion>;
    return commit && branch && repository ? { commit, branch, repository } : null;
  } catch {
    return null;
  }
}
