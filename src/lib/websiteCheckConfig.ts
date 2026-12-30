// The free website check on the public site (/website-check). The ONE switch: OFF until its function is live, see docs/drafts/functions/check-any-website/README.md.
// While off the address shows the normal "not found" page, and nothing links to it. Kept free of other imports, so App.tsx can ask without loading anything.
export const websiteCheckOn: boolean = false;
export const websiteCheckPath = "/website-check";
