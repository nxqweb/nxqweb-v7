// The client's saved logo, ready for a preview of their website.
import type { SiteBrandGateway } from "./siteBrand";
import { NO_PREVIEW_BRAND, type PreviewBrand } from "./sitePreview";

// Whether a logo needs a light or a dark backing to stay readable: the same rule as the website template's script (chooseTone in templates/business-v2/app.js). "" when it cannot be read.
export async function logoTone(url: string): Promise<PreviewBrand["logoTone"]> {
  try {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = url;
    await image.decode();
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return "";
    context.drawImage(image, 0, 0, size, size);
    const { data } = context.getImageData(0, 0, size, size);
    let solid = 0;
    let light = 0;
    for (let index = 0; index < data.length; index += 4) {
      if (data[index + 3] < 128) continue;
      solid += 1;
      light += 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
    }
    if (solid === 0) return "";
    return solid / (size * size) > 0.95 || light / solid / 255 < 0.5 ? "light" : "dark";
  } catch { return ""; }
}

// Only the logo: a design brings its own background. A logo the team has hidden stays out, like on the real site. Nothing saved, or not reachable: the first letter of the name is used.
export async function readSavedLogo(gateway: SiteBrandGateway | null, previewUrl: (storagePath: string) => Promise<string | null>): Promise<PreviewBrand> {
  try {
    const brand = await gateway?.list();
    if (!brand?.logo || brand.logo.ownerHidden) return NO_PREVIEW_BRAND;
    const logoUrl = (await previewUrl(brand.logo.storagePath)) ?? "";
    return logoUrl ? { ...NO_PREVIEW_BRAND, logoUrl, logoTone: await logoTone(logoUrl), logoShowName: brand.logoShowName } : NO_PREVIEW_BRAND;
  } catch { return NO_PREVIEW_BRAND; }
}
