import { useEffect, useRef, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabaseClient";
import { hideStorePhotoNotice, listStorePhotos, storePhotoWords, type StorePhotoCheck, type StorePhotoPurpose } from "../lib/storePhotoUpload";

// The pictures that are not in the store: still being checked, or not used and why. It looks again by itself while something is being checked.
type Props = { purpose: StorePhotoPurpose; productId?: string; /** change it after an upload to look again */ refresh?: number; /** a check finished: the page should load its pictures again */ onFinished?: () => void };
const LOOK_AGAIN_MS = 10_000, STOP_LOOKING_AFTER = 30; // five minutes; after that a page reload shows the latest

export function StorePhotoChecks({ purpose, productId, refresh = 0, onFinished }: Props) {
  const [checks, setChecks] = useState<StorePhotoCheck[]>([]);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; }, [onFinished]);

  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    let stopped = false, timer = 0, looks = 0, waiting = new Set<string>();
    async function look() {
      const found = await listStorePhotos(client, purpose, productId);
      if (stopped) return;
      looks += 1;
      if (found) {
        const shown = found.filter((item) => item.state !== "live");
        const still = new Set(shown.filter((item) => item.state === "checking").map((item) => item.fileId));
        setChecks(shown);
        if ([...waiting].some((id) => !still.has(id))) finished.current?.();
        waiting = still;
      }
      if (waiting.size && looks < STOP_LOOKING_AFTER) timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
    }
    void look();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [purpose, productId, refresh]);

  async function putAway(fileId: string) {
    if (supabase && await hideStorePhotoNotice(supabase, fileId)) setChecks((current) => current.filter((item) => item.fileId !== fileId));
  }

  if (!checks.length) return null;
  return (
    <div style={{ display: "grid", gap: "0.75rem", margin: "0.75rem 0" }} role="status" data-testid="store-photo-checks">
      {checks.map((check) => {
        const words = storePhotoWords(check);
        return (
          <article className="owner-message-card" key={check.fileId}>
            <div className="owner-message-top"><strong>{check.state === "checking" ? <ShieldCheck size={16} aria-hidden="true" /> : <ShieldAlert size={16} aria-hidden="true" />} {words.title}</strong><span>{check.fileName}</span></div>
            <p className="subtle">{words.text}</p>
            {check.state !== "checking" ? <button className="icon-btn" type="button" onClick={() => void putAway(check.fileId)}>Got it</button> : null}
          </article>
        );
      })}
    </div>
  );
}
