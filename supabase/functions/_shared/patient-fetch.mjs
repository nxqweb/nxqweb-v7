// Asks the database a second time when it says "not yet" to a brand-new pass.
// Supabase turns a key or a fresh login into a pass stamped with the time to the second. Now and then the database's own clock is a moment behind that stamp, and it answers
// 401 "JWT issued at future" (code PGRST303). Read in the staging logs on 2026-12-30: about 1 in 20 first calls of the maintenance worker.
// The request was turned away before anything ran, so sending the same one again is safe, also for saving. Every other answer is passed on untouched, an expired login too.
const WAITS = [700, 1500];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {Response} answer @returns {Promise<boolean>} */
export async function passTooNew(answer) {
  if (answer.status !== 401) return false;
  try {
    const body = await answer.clone().json();
    return body?.code === "PGRST303" && /issued at future|not yet valid/i.test(String(body.message));
  } catch { return false; }
}

/**
 * @param {typeof fetch} [send]
 * @param {(ms: number) => Promise<unknown>} [wait]
 * @returns {typeof fetch}
 */
export function patientFetch(send, wait = sleep) {
  return async (input, init) => {
    const go = send ?? globalThis.fetch;
    // A Request object can be read once only, so each try gets its own copy.
    const again = () => go(input instanceof Request ? input.clone() : input, init);
    let answer = await again();
    for (const ms of WAITS) {
      if (!(await passTooNew(answer))) return answer;
      await wait(ms);
      answer = await again();
    }
    return answer;
  };
}
