// Turns a raw database or network message into words the owner can act on. Our own messages ("Choose a client first.") are already plain and pass through.
// The original goes to the browser console, so nothing is lost for finding the cause.
const rules: [RegExp, string][] = [
  [/failed to fetch|load failed|networkerror|network request failed/i, "No connection. Check your internet and try again."],
  [/\bjwt\b|token is expired|refresh token|not authenticated|auth session missing/i, "Your login ran out. Please log in again."],
  [/permission denied for|row-level security/i, "Your login is not allowed to do this. Log in as the owner and try again."],
  [/schema cache|(?:function|relation|column) .*does not exist/i, "This part is not switched on in the database yet."],
  [/statement timeout|timed out|gateway time-?out|upstream/i, "That took too long. Please try again in a minute."],
  [/non-2xx status|failed to send a request to the edge function|relay error/i, "The server did not finish this. Please try again in a minute."],
  [/requires a where clause/i, "This could not be saved, and nothing was changed. It is a mistake on our side, not yours."],
  [/duplicate key value/i, "This already exists."],
  [/violates .*constraint|invalid input (?:syntax|value)|syntax error at|cannot coerce|null value in column/i, "The database did not accept this. Check what you typed and try again."],
];

// The same for something caught: the database client hands over a plain object, not an Error, so asking "is it an Error?" would hide the reason.
export function caughtWords(caught: unknown): string {
  const message = (caught as { message?: unknown } | null)?.message;
  return plainError(typeof message === "string" ? message : "") || "Something went wrong. Please try again in a minute.";
}

// For people outside the business (shoppers): a sentence our own function wrote for them passes, anything else becomes the given sentence.
export function publicError(error: { code?: string; message: string }, otherwise: string): string {
  if (error.code === "P0001" && error.message) return error.message;
  console.warn("Shown in plain words:", error.message);
  return otherwise;
}

export function plainError(message: string | null | undefined): string {
  if (!message) return "";
  const plain = rules.find(([pattern]) => pattern.test(message))?.[1];
  if (!plain) return message;
  console.warn("Shown in plain words:", message);
  return plain;
}
