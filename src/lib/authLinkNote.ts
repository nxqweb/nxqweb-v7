// Links from our emails come back to the site with the outcome in the address (#error_code=otp_expired or #type=signup). The sign-in library reads and may clear it, so it is
// looked at first, once, when the page opens (supabaseClient imports this file before it creates the client).
export type AuthLinkNote = "expired" | "failed" | "confirmed" | "halfway" | "changed" | "";

export function readAuthLink(hash: string, search: string): AuthLinkNote {
  const parts = [new URLSearchParams(hash.replace(/^#/, "")), new URLSearchParams(search)];
  const value = (key: string) => parts.map((part) => part.get(key)).find(Boolean) ?? "";
  if (value("error_code") === "otp_expired") return "expired";
  if (value("error") || value("error_code") || value("error_description")) return "failed";
  // A new email address needs a yes from both inboxes: the first link brings only a message, the second one the finished change.
  if (/^confirmation link accepted/i.test(value("message"))) return "halfway";
  if (value("access_token") && value("type") === "email_change") return "changed";
  return value("access_token") && ["signup", "email", "invite"].includes(value("type")) ? "confirmed" : "";
}

export const authLinkNote: AuthLinkNote = typeof window === "undefined" ? "" : readAuthLink(window.location.hash, window.location.search);
