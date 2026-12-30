// Offline test: the pure rules behind the client's LOGO and BACKGROUND card (src/lib/siteBrand.ts), 2026-12-02. No browser, no database, no storage.
// Proves: what the database returns is re-checked before the page trusts it, SVG and big or odd files are refused in plain words, the store's size and rights rules are reused,
// pictures are shrunk without losing a logo's see-through areas, every database refusal gets a friendly sentence, and the card is still only a parked patch.
import fs from "node:fs";
import {
  BACKGROUND_CHOICES, MAX_PICK_BYTES, MAX_PUBLISH_BYTES, brandErrorMessage, brandFromRow, brandProblem, canSave, fitPlan, fitsBuilder, pictureStatus, savedMessage, sizeAdvice,
} from "../src/lib/siteBrand.ts";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const CLIENT = "11111111-1111-4111-8111-111111111111";
const FILE = "22222222-2222-4222-8222-222222222222";
const pic = (extra = {}) => ({ file_id: FILE, file_name: "logo.png", storage_path: `${CLIENT}/1700000000-logo.png`, scan_status: "clean", released: true, owner_hidden: false, ...extra });
const row = (extra = {}) => ({ client_id: CLIENT, logo: pic(), background: null, settings: { logo_show_name: true, background_mode: "none" }, ...extra });

// ---- what the database returned is re-checked ----
check("a normal answer is read as it is", (() => { const b = brandFromRow(row({ background: pic({ file_name: "bg.jpg", storage_path: `${CLIENT}/2-bg.jpg` }), settings: { logo_show_name: false, background_mode: "image" } })); return b.clientId === CLIENT && b.logo?.fileName === "logo.png" && b.background?.fileName === "bg.jpg" && b.logoShowName === false && b.backgroundMode === "image"; })());
check("a missing, odd or empty answer gives the plain empty state, never a crash", [null, undefined, "x", 5, [], {}, { settings: "no" }, { logo: "no", settings: null }].every((v) => { const b = brandFromRow(v); return b.logo === null && b.background === null && b.logoShowName === true && b.backgroundMode === "none"; }));
check("a picture outside the client's OWN folder, or with a trick in its path, is ignored (it could otherwise be previewed or requested)", [
  { storage_path: "22222222-2222-4222-8222-222222222222/x.png" }, { storage_path: `${CLIENT}/../other/x.png` }, { storage_path: `${CLIENT}//x.png` }, { storage_path: `${CLIENT}\\x.png` }, { storage_path: "" }, { storage_path: null }, { storage_path: `/${CLIENT}/x.png` }, { storage_path: `https://evil.test/${CLIENT}/x.png` },
].every((bad) => brandFromRow(row({ logo: pic(bad) })).logo === null));
check("a picture whose file id is not a real id is ignored", ["x", "", null, 5, `${FILE}; drop table`].every((id) => brandFromRow(row({ logo: pic({ file_id: id }) })).logo === null));
check("a picture is ignored when the client id itself is missing or wrong (no folder to check against)", brandFromRow({ ...row(), client_id: "nope" }).logo === null && brandFromRow({ ...row(), client_id: undefined }).logo === null);
check("an unknown background choice becomes 'none' (nothing hostile is passed on)", ["sparkle", "javascript:alert(1)", "", null, 5, "AURORA", "image "].every((m) => brandFromRow(row({ settings: { background_mode: m } })).backgroundMode === "none")
  && ["none", "image", "aurora", "grid", "spotlight"].every((m) => brandFromRow(row({ settings: { background_mode: m } })).backgroundMode === m));
check("show-name defaults to on and is off only for an explicit false", brandFromRow(row({ settings: {} })).logoShowName === true && brandFromRow(row({ settings: { logo_show_name: "no" } })).logoShowName === true && brandFromRow(row({ settings: { logo_show_name: false } })).logoShowName === false);
check("long text from the database is cut to size", (() => { const b = brandFromRow(row({ logo: pic({ file_name: "x".repeat(900), scan_status: "y".repeat(900) }) })); return b.logo.fileName.length === 255 && b.logo.scanStatus.length === 30; })());
check("the five choices are the five the database accepts, 'my own picture' last", BACKGROUND_CHOICES.map((c) => c.mode).join() === "none,aurora,grid,spotlight,image" && BACKGROUND_CHOICES.every((c) => c.label && c.hint));

// ---- what a saved picture says about itself ----
check("a clean, released picture says it is ready and when it shows; a pending one says it is being checked", pictureStatus({ scanStatus: "clean", released: true, ownerHidden: false }).tone === "ok" && /next time your site is updated/.test(pictureStatus({ scanStatus: "clean", released: true, ownerHidden: false }).text) && pictureStatus({ scanStatus: "pending", released: false, ownerHidden: false }).tone === "wait");
check("a flagged picture says it could not be used; one the owner hid says so and how to ask", pictureStatus({ scanStatus: "infected", released: false, ownerHidden: false }).tone === "bad" && (() => { const s = pictureStatus({ scanStatus: "clean", released: true, ownerHidden: true }); return s.tone === "bad" && /Hidden/.test(s.text) && /Message us/.test(s.text); })());

// ---- picking a file ----
const file = (name, type, size = 100_000) => ({ name, type, size });
check("PNG, JPG and WebP are fine, in any case, even with an odd or missing type when the name says so", [file("a.png", "image/png"), file("a.JPG", "image/jpeg"), file("a.jpeg", "image/jpeg"), file("a.webp", "image/webp"), file("a.png", ""), file("A.JPG", "")].every((f) => brandProblem(f) === ""));
check("SVG is refused with its own plain sentence (and cannot sneak in by name or type)", [file("a.svg", "image/svg+xml"), file("a.svg", ""), file("a.SVG", "image/png"), file("logo.png", "image/svg+xml")].every((f) => /SVG pictures are not supported/.test(brandProblem(f))));
check("other kinds are refused with the iPhone tip: GIF, PDF, HEIC, no type, no extension", [file("a.gif", "image/gif"), file("a.pdf", "application/pdf"), file("a.heic", "image/heic"), file("a", ""), file("a.png.exe", "application/x-msdownload")].every((f) => brandProblem(f) !== "" && !/SVG/.test(brandProblem(f))) && /Most Compatible/.test(brandProblem(file("a.heic", "image/heic"))));
check("an empty file or one over 25 MB is refused; 25 MB exactly is allowed", /empty/.test(brandProblem(file("a.png", "image/png", 0))) && /larger than 25 MB/.test(brandProblem(file("a.png", "image/png", MAX_PICK_BYTES + 1))) && brandProblem(file("a.png", "image/png", MAX_PICK_BYTES)) === "");

// ---- the store's rules are reused: size advice and ticks ----
const picked = (extra = {}) => ({ kind: "png", bytes: 500_000, width: 2400, height: 800, ...extra });
check("big enough pictures are 'great'; small ones need the extra tick; the wording is the store's", sizeAdvice("logo", picked()).level === "great" && sizeAdvice("logo", picked({ width: 600 })).mustAcknowledge === true && sizeAdvice("background", picked({ width: 1000 })).mustAcknowledge === true && sizeAdvice("background", picked({ width: 2200 })).level === "great");
check("the rights tick is ALWAYS required, for both a logo and a background", ["logo", "background"].every((k) => canSave(k, picked(), { rights: false, small: false }).ok === false && canSave(k, picked(), { rights: true, small: false }).ok === true));
check("a small picture also needs the 'I understand it may look soft' tick", ["logo", "background"].every((k) => canSave(k, picked({ width: 500 }), { rights: true, small: false }).ok === false && canSave(k, picked({ width: 500 }), { rights: true, small: true }).ok === true));
check("an unknown kind (SVG, GIF), an empty file or an unreadable size can never be saved", ["logo", "background"].every((k) => ["svg", "gif", undefined, ""].every((kind) => canSave(k, picked({ kind }), { rights: true, small: true }).ok === false) && canSave(k, picked({ bytes: 0 }), { rights: true, small: true }).ok === false && canSave(k, picked({ bytes: NaN }), { rights: true, small: true }).ok === false));
check("a big original (a 14 MB phone photo) CAN be saved because it is shrunk first; what must fit is the shrunk result", ["logo", "background"].every((k) => canSave(k, picked({ bytes: 14 * 1024 * 1024, width: 4000 }), { rights: true, small: false }).ok === true) && fitsBuilder(1_200_000) && !fitsBuilder(14 * 1024 * 1024));

// ---- shrinking without losing a logo's see-through areas ----
check("a logo keeps its type: a PNG stays a PNG (so see-through stays see-through), JPG and WebP stay as they are", fitPlan("logo", picked({ kind: "png", bytes: 9_000_000 })).type === "image/png" && fitPlan("logo", picked({ kind: "jpeg" })).type === "image/jpeg" && fitPlan("logo", picked({ kind: "webp" })).type === "image/webp");
check("a PNG logo is never turned into a lossy picture, whatever the size", fitPlan("logo", picked({ kind: "png", bytes: 9_000_000 })).qualities.join() === "1");
check("a big PNG background (a photo) becomes a JPEG; a small PNG background stays a PNG; WebP stays WebP", fitPlan("background", picked({ kind: "png", bytes: 3_000_000 })).type === "image/jpeg" && fitPlan("background", picked({ kind: "png", bytes: 300_000 })).type === "image/png" && fitPlan("background", picked({ kind: "webp" })).type === "image/webp" && fitPlan("background", picked({ kind: "jpeg" })).type === "image/jpeg");
check("nothing is ever made bigger, and nothing is wider than 2400 px", (() => { const small = fitPlan("logo", picked({ width: 800, height: 400 })); const huge = fitPlan("background", picked({ kind: "jpeg", width: 6000, height: 4000, bytes: 4_000_000 })); return small.width === 800 && small.height === 400 && huge.width === 2400 && huge.height === 1600 && huge.needsWork === true; })());
check("a picture that needs no change is left alone; one over the builder's limit is worked on", fitPlan("logo", picked()).needsWork === false && fitPlan("background", picked({ kind: "jpeg", bytes: 9 * 1024 * 1024 })).needsWork === true);
check("the builder limit is 8 MB and a result over it is refused", MAX_PUBLISH_BYTES === 8 * 1024 * 1024 && fitsBuilder(MAX_PUBLISH_BYTES) && !fitsBuilder(MAX_PUBLISH_BYTES + 1) && !fitsBuilder(0) && !fitsBuilder(NaN));

// ---- friendly sentences ----
check("every refusal the database can give has its own friendly sentence", [
  ["Website pictures need an active plan.", /active plan/], ["Client lifecycle does not allow website pictures.", /cannot be added to this account/], ["Only JPG, PNG or WebP pictures can be used on your website.", /JPG, PNG or WebP/],
  ["The picture must be smaller than 10 MB.", /over 10 MB/], ["That picture is already used somewhere else on your website. Choose a different file.", /already used/], ["Upload your background picture first.", /Upload your background/],
  ["That picture was not found in your files.", /could not be found/], ["Choose none, my own picture, or one of the built-in looks.", /not available/],
].every(([message, pattern]) => pattern.test(brandErrorMessage(new Error(message)))));
check("an unknown error shows a calm generic sentence and never the server's own words", (() => { const out = brandErrorMessage(new Error("duplicate key value violates unique constraint client_site_photos_one_logo_idx at /srv/db")); return /Nothing was changed/.test(out) && !/constraint|duplicate|srv/.test(out) && /Nothing was changed/.test(brandErrorMessage(undefined)) && /Nothing was changed/.test(brandErrorMessage(42)); })());
check("the saved messages say the picture is checked first and shows after the next update (no false promise of 'right away')", ["logo", "background"].every((k) => /checked for safety/.test(savedMessage(k)) && /next time your site is updated/.test(savedMessage(k)) && !/right away/.test(savedMessage(k))));

// ---- it is still a parked patch ----
const patchPath = "docs/drafts/patches/15_portal_brand.patch";
// Parked: no page uses the card and the patch exists. Adopted (deploy day): the patch was applied and removed, so pages use the card and the patch file is gone.
const adoptedUi = fs.existsSync("src/pages") && !fs.existsSync(patchPath);
check("the lib does not call the database or storage, and no page in src uses the card yet (unless the portal patch was adopted)", (() => {
  const lib = fs.readFileSync("src/lib/siteBrand.ts", "utf8");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);
  const users = walk("src").filter((f) => f !== "src/lib/siteBrand.ts" && /siteBrand|ClientSiteBrand|list_my_site_brand|save_my_site_brand/.test(fs.readFileSync(f, "utf8")));
  const code = lib.replace(/\/\/.*$/gm, ""); // comments may mention the words; only the code counts
  return !/\.rpc\(|\.storage\b|supabase|fetch\(|console\./.test(code) && (adoptedUi ? users.length > 0 : users.length === 0);
})());
check("the portal patch exists and still applies cleanly to today's pages (checked, not applied) - or it was adopted", adoptedUi || fs.existsSync(patchPath) && (await import("node:child_process")).spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0);

const cardSource = fs.existsSync("src/components/ClientSiteBrand.tsx") ? fs.readFileSync("src/components/ClientSiteBrand.tsx", "utf8") : "";
check("pressing 'Check picture status' clears the leftover save message (finding F12: it kept saying 'being checked' after the picture was Ready)", /onClick=\{\(\) => \{ setMessage\(""\); void refresh\(\); \}\} type="button">Check picture status/.test(cardSource));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll site brand portal-rule checks passed (offline).");
process.exit(failures ? 1 : 0);
