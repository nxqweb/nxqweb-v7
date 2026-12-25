// Runs the work for every item, four at a time: a thousand products take a minute or two, and the database is never flooded. When work gives back false, no new item is started.
export async function fourAtATime<T>(items: T[], work: (item: T) => Promise<boolean>): Promise<void> {
  let at = 0;
  let going = true;
  const worker = async () => {
    while (going && at < items.length) {
      const item = items[at];
      at += 1;
      if (!(await work(item))) going = false;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, worker));
}
