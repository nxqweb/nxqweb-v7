import { legalLastUpdated, legalReviewComplete } from "./legalContent.ts";

// The version a new client agrees to is the date on the pages. While the pages are a draft nobody is asked to agree to them and nothing is sent.
export const termsVersion = (reviewed: boolean = legalReviewComplete, updated: string = legalLastUpdated): string => (reviewed ? updated : "");
export const signupTermsData = (agreed: boolean, version: string = termsVersion()): { terms_version?: string } => (agreed && version ? { terms_version: version } : {});
export const signupTermsProblem = (agreed: boolean, version: string = termsVersion()): string => (version && !agreed ? "Please agree to the Terms of Service and the Privacy Policy first." : "");
