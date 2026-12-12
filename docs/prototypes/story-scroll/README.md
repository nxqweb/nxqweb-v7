# Story scroll prototype (2026-12-09)

A standalone page, not connected to any client site, the builder or the portal. Open `index.html` in a browser and scroll.

**What it shows:** a pinned scene whose picture and words follow how far you have scrolled, like scrubbing a video, without a video file. The picture is drawn live on a canvas from one number (progress 0 to 1), so the same position always gives the same frame.
**What it does for safety and comfort:** no network requests, no libraries, no cookies; draws at most 2x pixels; one drawing pass per animation frame; if the visitor asked their device for less motion (or the canvas is missing) the whole thing falls back to plain stacked text with no pinning.

## Honest notes for turning this into a real option
- **Real footage instead of a drawing:** two ways. (1) Many still images, one per step of progress (smooth, but heavy: dozens of images per page). (2) A video whose current time follows the scroll (lighter, but it only looks smooth if the video is encoded with very frequent key frames, and phones can stutter). Either one needs a real file from the client or from us, and a size limit.
- **Cost and speed:** a heavy scene can make a site slow on a cheap phone. A real option needs a size budget, a lazy load, and a "simple version" for slow connections.
- **Accessibility:** keep the reduced-motion fallback; never hide the only copy of important words inside the animation.
- **Pipeline:** to ship this it becomes one more option in the setup form (like "Gentle reveal"), written into the plan and read by the template. That is a gated function deploy and a portal deploy.

## Phone-size check (2026-12-10, emulated, not a real phone)
Opened at 360x640 and 390x844 (touch emulation) and an iPhone 13 profile, scrolled start to end: no sideways overflow, no script errors, no outside network requests, the scene moves through all five steps and the progress bar fills. With reduced motion on, the plain text version shows. A scripted scroll ran at about 61 frames per second on this server's CPU, which says nothing about a cheap phone. One visual note: in the last scene the small body text sits on a bright orange glow and is the weakest contrast in the page; a real version should darken that area or the text backing. Still open: a real-phone feel test (a borrowed phone is enough), real footage, a size budget and a slow-phone fallback.
