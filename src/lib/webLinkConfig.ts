// Terium Web Link: one shared page for every company on the same job (docs/WEB_LINK.md). The ONE switch. It is OFF until the owner says yes to it; the database part is draft 92.
// Order: apply draft 92, set this to true and publish the site, then the owner turns it on in the database and says how many jobs a company may run.
// Kept free of other imports, so App.tsx can ask without loading anything.
export const webLinkOn: boolean = false;
export const isLinkPath = (path: string) => webLinkOn && /^\/link(\/|$)/.test(path);
