// What the owner reads about a caught file. Pure text work, so scripts/test-photo-safety.mjs can check every sentence. There is no address, link or path in here on purpose:
// a caught file cannot be opened or downloaded by anyone, and this page must not even hold the means to try.
export type CaughtFile = {
  fileId: string; businessName: string; fileName: string; size: number | null; uploadedAt: string; caughtAt: string; removed: boolean;
  why: "virus" | "instructions"; names: string[]; reasons: string[]; meantFor: string; productName: string; caughtFromClient: number;
};
export type CaughtFiles = { caught: CaughtFile[]; notAnswering: number };

const text = (value: unknown, limit = 200) => (typeof value === "string" ? value.slice(0, limit) : "");
const texts = (value: unknown) => (Array.isArray(value) ? value : []).filter((item): item is string => typeof item === "string" && item.length > 0).map((item) => item.slice(0, 160)).slice(0, 10);

export function readCaughtFiles(value: unknown): CaughtFiles | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const answer = value as Record<string, unknown>;
  if (!Array.isArray(answer.caught)) return null;
  return {
    notAnswering: Number(answer.not_answering) || 0,
    caught: answer.caught.flatMap((row) => {
      const item = row && typeof row === "object" ? row as Record<string, unknown> : {};
      if (typeof item.file_id !== "string") return [];
      return [{
        fileId: item.file_id, businessName: text(item.business_name) || "Unknown client", fileName: text(item.file_name, 255) || "File without a name", size: typeof item.file_size === "number" ? item.file_size : null,
        uploadedAt: text(item.uploaded_at), caughtAt: text(item.caught_at), removed: item.removed === true, why: item.why === "instructions" ? "instructions" as const : "virus" as const,
        names: texts(item.names), reasons: texts(item.reasons), meantFor: text(item.meant_for), productName: text(item.product_name), caughtFromClient: Number(item.caught_from_client) || 1,
      }];
    }),
  };
}

export function whyCaught(file: CaughtFile): string {
  if (file.why === "instructions") return `It has text in it that ${file.reasons.length ? file.reasons.join(", and ") : "looks written to an AI instead of to people"}. That can be a trick to make an AI do something wrong, or an innocent sentence.`;
  return file.names.length ? `The virus check found: ${file.names.join(", ")}.` : "The virus check says this file is dangerous.";
}

export function whereItWasGoing(file: CaughtFile): string {
  if (file.meantFor === "product") return file.productName ? `a picture for the product "${file.productName}"` : "a product picture";
  if (file.meantFor === "logo") return "the store's logo";
  if (file.meantFor === "background") return "the store's background";
  if (file.meantFor === "page") return "the picture on the store's own page";
  if (file.meantFor === "website") return "a website photo";
  if (file.meantFor === "shopper") return "a picture a shopper added to a request in the store";
  return "a file for the team";
}

export function whatTheClientWasTold(file: CaughtFile): string {
  if (file.meantFor === "shopper") return "The client knows a shopper's file was blocked and can still answer the request.";
  return file.why === "instructions"
    ? "The client knows the file is locked and why, and was asked to use a fresh copy, or to message us if the text belongs there."
    : "The client knows the file is locked, and was asked to run a virus scan on the device it came from and upload a fresh copy.";
}

/** The one thing left to do besides removing it, or an empty text when there is nothing. */
export function extraStep(file: CaughtFile): string {
  if (file.caughtFromClient >= 3) return `This is file number ${file.caughtFromClient} caught from this client in 90 days. Send them a message: ${file.meantFor === "shopper" ? "somebody may be bothering their store" : "their computer or phone probably has a virus, and somebody should look at it"}.`;
  return "";
}
