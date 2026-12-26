// "Delete my data", the part that does the work once a deletion is due: files, then every row, then the login (docs/drafts/migrations/64_delete_my_data.sql).
// The database decides what is due and refuses everything while the owner's switch is off. Each step can be repeated, so a run that was cut off goes on where it stopped.
export const MOST_PER_RUN = 5;
const MOST_FILE_ROUNDS = 200; // 500 files each; more than that goes on in the next run

export async function runDueDeletions(store, now = () => Date.now()) {
  const stopAt = now() + 75_000; // never start another one shortly before the platform cuts the run off
  const done = []; const problems = [];
  for (let turn = 0; turn < MOST_PER_RUN && now() < stopAt; turn += 1) {
    const request = await store.nextDue();
    if (!request) break;
    try {
      let previous = "";
      for (let round = 0; ; round += 1) {
        const files = await store.files(request);
        if (!files.length) break;
        const first = `${files[0].bucket}/${files[0].path}`;
        if (first === previous) throw new Error("The file storage did not remove a file.");
        if (round >= MOST_FILE_ROUNDS || now() >= stopAt) throw new Error("There are still files to remove. The next run goes on.");
        previous = first;
        const perBucket = new Map();
        for (const file of files) perBucket.set(file.bucket, [...(perBucket.get(file.bucket) ?? []), file.path]);
        for (const [bucket, paths] of perBucket) await store.removeFiles(bucket, paths);
      }
      const erased = await store.erase(request);
      if (erased.login) await store.removeLogin(erased.login);
      await store.finish(request);
      done.push(request);
    } catch (error) {
      const problem = (error instanceof Error ? error.message : "The deletion stopped.").slice(0, 500);
      problems.push(problem);
      await store.note(request, problem);
    }
  }
  return { done: done.length, problems };
}
