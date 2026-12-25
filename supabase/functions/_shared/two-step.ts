// Two-step login on the server. Whoever set up a second step must have used it in this session: a stolen password alone then opens nothing.
// Nobody is locked out by it: an account without a second step works as before.
// Wrapped around auth.getUser in every function that acts for a signed-in person, so such a session looks like "not signed in". The database side is draft migration 57.
type Factor = { status?: string };
type UserAnswer<U> = { data: { user: U | null }; error: unknown };

export function sessionLevel(authorization: string | null): string {
  try {
    const body = String(authorization || "").replace(/^Bearer\s+/i, "").split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    return String(JSON.parse(atob(body.padEnd(Math.ceil(body.length / 4) * 4, "="))).aal || "");
  } catch { return ""; }
}

// The token itself was already checked by auth.getUser, so its level can be read as it is.
export async function withTwoStep<U extends { factors?: Factor[] }, A extends UserAnswer<U>>(request: Request, answer: Promise<A>): Promise<A> {
  const found = await answer;
  const hasSecondStep = found.data.user?.factors?.some((factor) => factor.status === "verified");
  if (!hasSecondStep || sessionLevel(request.headers.get("Authorization")) === "aal2") return found;
  return { data: { user: null }, error: new Error("The second login step is missing.") } as unknown as A;
}
