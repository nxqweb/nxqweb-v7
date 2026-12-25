// The exact settings a client enters at their domain company so the domain opens their Netlify site.
// Source: https://docs.netlify.com/manage/domains/configure-domains/configure-external-dns/ (read 2026-12-25).
// The main address uses the A record on purpose: every domain company offers it, while ALIAS/ANAME (Netlify's first choice) is missing at some.

export const NETLIFY_MAIN_ADDRESS = "75.2.60.5";

// Endings with two parts, so that shop.co.uk counts as a main address and not as "shop" under co.uk.
const twoPartEnding = /\.(?:co|com|net|org|gov|edu|ac)\.[a-z]{2}$/;

/** "www.shop.com" and "shop.com" are the same request: both get set up. */
export function mainAddress(domain) {
  return String(domain || "").trim().toLowerCase().replace(/^www\./, "");
}

/** "foo.netlify.app" from Netlify's own answer about the site, or "" when the answer has no usable name. */
export function netlifyHost(site) {
  for (const value of [site?.default_domain, site?.name ? `${site.name}.netlify.app` : ""]) {
    const host = String(value || "").trim().toLowerCase();
    if (/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.netlify\.app$/.test(host)) return host;
  }
  return "";
}

/** The records to enter, or [] when the site's own address is not known (then nothing is shown rather than a guess). */
export function domainRecords(domain, host) {
  const main = mainAddress(domain);
  if (!main || !host) return [];
  const labels = main.split(".");
  const baseLabels = twoPartEnding.test(main) ? 3 : 2;
  if (labels.length > baseLabels) return [{ type: "CNAME", name: labels.slice(0, -baseLabels).join("."), value: host }];
  return [{ type: "A", name: "@", value: NETLIFY_MAIN_ADDRESS }, { type: "CNAME", name: "www", value: host }];
}

/** One line per record; src/lib/domainGuides.ts reads these lines back into a table. */
export function domainInstructions(records) {
  if (!records.length) return "";
  return [
    ...records.map((record) => `Type: ${record.type} | Name: ${record.name} | Value: ${record.value}`),
    records.length > 1 ? "Enter both. The CNAME one also shows us the domain is really yours." : "This also shows us the domain is really yours.",
    "On Cloudflare, set the cloud next to each one to gray (DNS only).",
    "If there is already a record with the same type and name, change it instead of adding a second one. It can take up to a day to work.",
  ].join("\n");
}
