// Turns the picture an owner picks into a small, clean logo for their booking page. It is redrawn in the browser, so hidden data in the file (such as where a photo was taken) never leaves it.
import { logoKind, logoMaxFileBytes, svgProblems } from "./logoRules";
import { LOGO_TEXT_MAX, safeLogo } from "./bookingLook";

export async function bookingLogoFromFile(file: File): Promise<string> {
  const kind = logoKind(file.type, file.name);
  if (!kind) throw new Error("Please choose a PNG, JPG, WEBP or SVG logo.");
  if (file.size > logoMaxFileBytes) throw new Error("That file is over 10 MB. Please choose a smaller one.");
  if (kind === "svg" && svgProblems(await file.text()).length > 0) throw new Error("That SVG has parts we cannot use safely. Please export it as a PNG and try again.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => { throw new Error("That picture could not be opened. Please try another file."); });
    const wide = image.naturalWidth || 600; const tall = image.naturalHeight || 300;
    for (const side of [600, 480, 360, 260, 180]) {
      const scale = kind === "svg" ? side / Math.max(wide, tall) : Math.min(1, side / Math.max(wide, tall));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(wide * scale)); canvas.height = Math.max(1, Math.round(tall * scale));
      const context = canvas.getContext("2d");
      if (!context) break;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const tries = kind === "jpeg" ? [canvas.toDataURL("image/jpeg", 0.86)] : [canvas.toDataURL("image/webp", 0.9), canvas.toDataURL("image/png")];
      const found = tries.find((text) => text.length <= LOGO_TEXT_MAX && safeLogo(text));
      if (found) return found;
    }
    throw new Error("That logo is too detailed to save. Please try a simpler picture.");
  } finally { URL.revokeObjectURL(url); }
}

// Whether a logo needs a light or a dark plate to stay readable: the same rule as the website template (chooseTone in templates/business-v2/app.js).
export function toneOfLogo(image: HTMLImageElement): "light" | "dark" | "" {
  try {
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size; canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "";
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let solid = 0; let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      solid += 1;
      light += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    if (!solid) return "";
    return solid / (size * size) > 0.95 || light / solid / 255 < 0.5 ? "light" : "dark";
  } catch { return ""; }
}
