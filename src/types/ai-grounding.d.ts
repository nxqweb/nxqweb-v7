declare module "*/ai-grounding.mjs" {
  export const unsupportedMarketingClaimRules: ReadonlyArray<readonly [string, RegExp, RegExp]>;
  export function findUnsupportedMarketingClaims(strategy: unknown, input: unknown): string[];
}
