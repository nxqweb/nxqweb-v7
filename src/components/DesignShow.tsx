import { useState } from "react";
import type { SitePictures } from "../lib/siteDesigner";

// A drawn home page, as pictures from top to bottom that can be scrolled like the page itself. Never its code: that only runs on the client's own website, away from the portal.
type Device = keyof SitePictures;
export default function DesignShow({ pictures, name }: { pictures: SitePictures; name: string }) {
  const [device, setDevice] = useState<Device>(() => (window.innerWidth < 900 && pictures.phone.length ? "phone" : "wide"));
  const shown = pictures[device];
  return (
    <div className="design-show">
      <div aria-label="Size" className="site-preview-switch" role="group">
        {(["wide", "phone"] as const).map((item) => <button aria-pressed={device === item} className={device === item ? "answer-chip active" : "answer-chip"} disabled={!pictures[item].length} key={item} onClick={() => setDevice(item)} type="button">{item === "wide" ? "Computer" : "Phone"}</button>)}
      </div>
      {/* scrollable, so it has to be reachable with a keyboard */}
      <div aria-label={`Your home page on a ${device === "wide" ? "computer" : "phone"}. Scroll to see all of it.`} className={`design-pictures design-pictures-${device}`} key={device} role="region" tabIndex={0}>
        {shown.map((data, i) => <img alt={i === 0 ? `The top of the home page of ${name}` : `Further down, part ${i + 1} of ${shown.length}`} key={i} loading={i > 1 ? "lazy" : undefined} src={`data:image/jpeg;base64,${data}`} />)}
      </div>
      <p className="subtle">These are pictures. On the real page things move when you scroll or touch them.</p>
    </div>
  );
}
