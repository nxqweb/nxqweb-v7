// Manual-testing harness (never part of the production build): mounts the logo and background card with an in-memory fake of the brand functions and of the uploader,
// no login, no network. The fake copies the database rules (kinds, one file one role, own folder, mode needs a picture). The test drives scan results and failures
// through window.brandSim.
import { createRoot } from "react-dom/client";
import "../../../src/styles/nxq.css";
import "../../../src/styles/portal-premium.css";
import "../../../src/styles/portal-polish.css";
import "../../../src/styles/final-frontend-polish.css";
import "../../../src/styles/plan-forms.css";
import "../../../src/styles/nxqx-neural-glass.css";
import "../../../src/styles/premium-v2.css";
import { ClientSiteBrand } from "../../../src/components/ClientSiteBrand";
import { brandFromRow, type BackgroundMode, type BrandKind, type SiteBrandGateway } from "../../../src/lib/siteBrand";
import type { PhotoUploader } from "../../../src/lib/sitePhotos";

const CLIENT = "11111111-1111-4111-8111-111111111111";
type Stored = { fileId: string; fileName: string; type: string; size: number; scan: string; released: boolean; hidden: boolean };
type Sim = {
  files: Record<string, Stored>; logo: string | null; background: string | null; showName: boolean; mode: BackgroundMode;
  uploads: { name: string; type: string; size: number; width: number; height: number; cornerAlpha: number }[]; calls: string[];
  scan: (kind: BrandKind, status: string, released: boolean) => void; hide: (kind: BrandKind, hidden: boolean) => void; failNextSave: string;
};
let counter = 0;
const sim: Sim = {
  files: {}, logo: null, background: null, showName: true, mode: "none", uploads: [], calls: [], failNextSave: "",
  scan(kind, status, released) { const id = kind === "logo" ? sim.logo : sim.background; if (id) sim.files[id] = { ...sim.files[id], scan: status, released }; },
  hide(kind, hidden) { const id = kind === "logo" ? sim.logo : sim.background; if (id) sim.files[id] = { ...sim.files[id], hidden }; },
};
(window as unknown as { brandSim: Sim }).brandSim = sim;

const row = (id: string | null) => {
  if (!id) return null;
  const f = sim.files[id];
  return { file_id: f.fileId, file_name: f.fileName, storage_path: `${CLIENT}/${f.fileName}`, scan_status: f.scan, released: f.released, owner_hidden: f.hidden };
};

const gateway: SiteBrandGateway = {
  async list() {
    sim.calls.push("list");
    return brandFromRow({ client_id: CLIENT, logo: row(sim.logo), background: row(sim.background), settings: { logo_show_name: sim.showName, background_mode: sim.mode } });
  },
  async save(kind, fileId) {
    sim.calls.push(`save:${kind}:${fileId}`);
    if (sim.failNextSave) { const message = sim.failNextSave; sim.failNextSave = ""; throw new Error(message); }
    const file = sim.files[fileId];
    if (!file) throw new Error("That picture was not found in your files.");
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Only JPG, PNG or WebP pictures can be used on your website.");
    if (file.size > 10 * 1024 * 1024) throw new Error("The picture must be smaller than 10 MB.");
    if (kind === "logo") sim.logo = fileId; else { sim.background = fileId; sim.mode = "image"; }
  },
  async remove(kind) {
    sim.calls.push(`remove:${kind}`);
    if (kind === "logo") sim.logo = null; else { sim.background = null; if (sim.mode === "image") sim.mode = "none"; }
  },
  async saveSettings(input) {
    sim.calls.push(`settings:${JSON.stringify(input)}`);
    if (input.backgroundMode === "image" && !sim.background) throw new Error("Upload your background picture first.");
    if (typeof input.logoShowName === "boolean") sim.showName = input.logoShowName;
    if (input.backgroundMode) sim.mode = input.backgroundMode;
  },
};

const upload: PhotoUploader = async (file) => {
  // what really reached the uploader: its true pixel size and whether the top-left corner is still see-through (a logo must keep its see-through areas)
  let width = 0, height = 0, cornerAlpha = -1;
  try {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width; height = bitmap.height;
    const canvas = document.createElement("canvas"); canvas.width = 4; canvas.height = 4;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) { context.drawImage(bitmap, 0, 0, 4, 4); cornerAlpha = context.getImageData(0, 0, 1, 1).data[3]; }
    bitmap.close();
  } catch { /* leave the zeros */ }
  sim.uploads.push({ name: file.name, type: file.type, size: file.size, width, height, cornerAlpha });
  if (file.name.includes("fail")) return { ok: false, message: "The photo could not be uploaded. Nothing was saved." };
  counter += 1;
  const fileId = `${String(counter).padStart(8, "0")}-0000-4000-8000-000000000000`;
  sim.files[fileId] = { fileId, fileName: file.name, type: file.type, size: file.size, scan: "pending", released: false, hidden: false };
  return { ok: true, fileId };
};

// A tiny see-through-safe preview so the saved picture shows (a real portal asks storage for a short-lived link).
const previewUrl = async () => "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
createRoot(document.getElementById("root") as HTMLElement).render(<ClientSiteBrand gateway={gateway} previewUrl={previewUrl} upload={upload} />);
