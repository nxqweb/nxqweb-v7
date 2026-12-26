import { useCallback, useRef, useState } from "react";
import { friendlyReceptionistError, type SaveAnswer } from "../../lib/receptionist";

// One save at a time, with plain words for what happened. Used by every part of the Receptionist tab.
export function useSaving() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<void | SaveAnswer>, done: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true; setBusy(true); setNotice(""); setError("");
    try {
      const answer = await work();
      if (answer && !answer.ok) { setError(friendlyReceptionistError(answer.reason)); return false; }
      setNotice(done);
      return true;
    } catch (failure) { setError(friendlyReceptionistError(failure)); return false; }
    finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, notice, error, run };
}
