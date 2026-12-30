// A write whose answer nobody looked at hid for months that the tables of a launch had been closed: the tool said "ok" and nothing was saved. Side writes now at least leave a line in the function's log.
type Write = PromiseLike<{ error: { message: string } | null }>;
export async function noted(what: string, write: Write): Promise<boolean> {
  const { error } = await write;
  if (error) console.error(`Could not save: ${what}`, error.message);
  return !error;
}
