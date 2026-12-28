// The database answers at most 1,000 rows to one question and does not say that it stopped there. A list that has to be complete (every client in a menu, every name) is asked for in parts.
// The question must be in a fixed order that ends with a unique column, or a row could fall between two parts.
export const partSize = 1000;
const mostParts = 50;

type Answer<Row, Failure> = { data: Row[] | null; error: Failure | null };
export async function everyRow<Row, Failure>(ask: (from: number, to: number) => PromiseLike<Answer<Row, Failure>>): Promise<Answer<Row, Failure>> {
  const rows: Row[] = [];
  for (let part = 0; part < mostParts; part += 1) {
    const answer = await ask(part * partSize, (part + 1) * partSize - 1);
    if (answer.error) return { data: null, error: answer.error }; // half a list would look like a whole one
    rows.push(...(answer.data ?? []));
    if ((answer.data ?? []).length < partSize) break;
  }
  return { data: rows, error: null };
}
