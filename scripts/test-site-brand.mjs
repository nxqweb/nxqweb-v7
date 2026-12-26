// Offline test: the builder side of the client's LOGO and BACKGROUND (supabase/functions/_shared/site-brand.mjs plus the parked patch docs/drafts/patches/15_builder_brand.patch), 2026-12-02.
// Pure rules run against hostile inputs; the patch is checked to apply to today's builder and to keep every protection the "Our work" photos already have.
// Nothing here needs a database, storage, GitHub or a key. The behaviour in a real browser is proven by scripts/manual/business-brand-e2e.mjs.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import {
  BACKGROUND_MODES, BACKGROUND_STYLES, MAX_BRAND_PUBLISH_BYTES, applyBrandConfig, brandFileName, buildBrandConfig, isMissingBrandFunction, selectBrandFiles, staleBrandFiles,
} from "../supabase/functions/_shared/site-brand.mjs";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }

const sha = "a".repeat(64);
const row = (extra = {}) => ({ file_id: "f1", bucket_id: "client-files", storage_path: "c1/logo.png", file_name: "my logo.png", file_type: "image/png", file_size: 5000, content_sha256: sha, role: "logo", alt_text: "Oak Ridge", ...extra });
const payload = (files, settings = {}) => ({ files, settings: { logo_show_name: true, background_mode: "none", ...settings } });

// the template's own file-name rules, read from the template so the two can never drift apart
const app = fs.readFileSync("templates/business-v1/app.js", "utf8");
const toRegExp = (literal) => { const i = literal.lastIndexOf("/"); return new RegExp(literal.slice(1, i), literal.slice(i + 1)); };
const logoRe = toRegExp(/const LOGO_SRC = (\/.+\/i);/.exec(app)[1]);
const bgRe = toRegExp(/const BACKGROUND_SRC = (\/.+\/i);/.exec(app)[1]);
const styleList = [...(/BACKGROUND_STYLES = new Set\(\[([^\]]+)\]\)/.exec(app)?.[1] || "").matchAll(/'([a-z]+)'/g)].map((m) => m[1]);

// ---- names are ours, never the client's ----
check("names come only from the role and the real type: logo.png, logo.jpg, logo.webp, background.png ...", [["logo", "image/png", "logo.png"], ["logo", "image/jpeg", "logo.jpg"], ["logo", "image/webp", "logo.webp"], ["background", "image/jpeg", "background.jpg"], ["background", "image/png", "background.png"]].every(([r, m, n]) => brandFileName(r, m) === n));
check("any other role or type is refused (work, SVG, GIF, empty, markup)", [["work", "image/png"], ["site", "image/png"], ["logo", "image/svg+xml"], ["logo", "image/gif"], ["logo", ""], ["logo", undefined], ["../logo", "image/png"], ["logo", "image/png; x"]].every(([r, m]) => { try { brandFileName(r, m); return false; } catch { return true; } }));
check("every name the helper can make is accepted by the TEMPLATE's own path rules", ["png", "jpeg", "webp"].every((t) => logoRe.test(`./brand/${brandFileName("logo", `image/${t}`)}`) && bgRe.test(`./brand/${brandFileName("background", `image/${t}`)}`)));
check("the style names the helper offers are exactly the ones the template accepts", JSON.stringify([...BACKGROUND_STYLES].sort()) === JSON.stringify(styleList.filter((s) => s !== "ambient").sort()) && BACKGROUND_MODES.includes("none") && BACKGROUND_MODES.includes("image"));

// ---- choosing what may be published ----
check("a good logo and a good background are both selected", (() => { const r = selectBrandFiles(payload([row(), row({ role: "background", file_id: "f2", file_type: "image/jpeg", storage_path: "c1/bg.jpg" })])); return r.selected.logo?.file_id === "f1" && r.selected.background?.file_id === "f2" && r.skipped.length === 0; })());
check("a hostile or unusable picture is skipped with a reason, never selected", [
  row({ bucket_id: "other" }), row({ storage_path: "" }), row({ storage_path: null }), row({ file_type: "image/svg+xml" }), row({ file_type: "text/html" }), row({ file_type: undefined }), row({ file_size: 0 }), row({ file_size: NaN }),
  row({ file_size: MAX_BRAND_PUBLISH_BYTES + 1 }), row({ file_size: "lots" }), row({ content_sha256: "abc" }), row({ content_sha256: null }), row({ content_sha256: "g".repeat(64) }), row({ role: "work" }), row({ role: "site" }), row({ role: undefined }), null, "x", 5,
].every((bad) => { const r = selectBrandFiles(payload([bad])); return !r.selected.logo && !r.selected.background && r.skipped.length === 1 && typeof r.skipped[0].reason === "string"; }));
check("an 8 MB picture is fine and one byte more is skipped", selectBrandFiles(payload([row({ file_size: MAX_BRAND_PUBLISH_BYTES })])).selected.logo !== undefined && MAX_BRAND_PUBLISH_BYTES === 8 * 1024 * 1024);
check("only ONE picture per role is used (a second is skipped, not guessed between)", (() => { const r = selectBrandFiles(payload([row(), row({ file_id: "f9" })])); return r.selected.logo.file_id === "f1" && r.skipped.length === 1 && r.skipped[0].file_id === "f9"; })());
check("a missing or odd payload gives an empty, safe answer", [null, undefined, "x", 5, [], {}, { files: "no" }, { files: {} }].every((v) => { const r = selectBrandFiles(v); return !r.selected.logo && !r.selected.background && r.settings.backgroundMode === "none" && r.settings.logoShowName === true; }));
check("the choices are read safely: unknown or hostile styles become 'none', show-name defaults to true", (() => {
  const mode = (m) => selectBrandFiles(payload([], { background_mode: m })).settings.backgroundMode;
  return ["none", "image", "aurora", "grid", "spotlight"].every((m) => mode(m) === m) && ["sparkle", "javascript:alert(1)", "", null, 5, "AURORA", "image "].every((m) => mode(m) === "none")
    && selectBrandFiles(payload([], { logo_show_name: false })).settings.logoShowName === false && selectBrandFiles(payload([], { logo_show_name: "no" })).settings.logoShowName === true;
})());

// ---- the two template fields ----
check("a published logo becomes brand.logo with the template's path, name shown by default", (() => { const c = buildBrandConfig({ published: { logo: "logo.png" }, settings: { logoShowName: true, backgroundMode: "none" } }); return c.logo.src === "./brand/logo.png" && c.logo.showName === true && c.background === null && logoRe.test(c.logo.src); })());
check("show-name off is passed on", buildBrandConfig({ published: { logo: "logo.webp" }, settings: { logoShowName: false } }).logo.showName === false);
check("'my own picture' becomes design.background (image) only when the picture was really published", (() => {
  const yes = buildBrandConfig({ published: { background: "background.jpg" }, settings: { backgroundMode: "image" } }).background;
  const no = buildBrandConfig({ published: {}, settings: { backgroundMode: "image" } }).background;
  return yes?.type === "image" && yes.src === "./brand/background.jpg" && bgRe.test(yes.src) && no === null;
})());
check("each built-in style becomes a style background and needs no picture file", BACKGROUND_STYLES.every((s) => { const b = buildBrandConfig({ published: {}, settings: { backgroundMode: s } }).background; return b?.type === "style" && b.style === s && styleList.includes(b.style); }));
check("a published background picture is NOT used when a built-in style or 'none' is chosen", ["none", "aurora", "grid"].every((m) => buildBrandConfig({ published: { background: "background.png" }, settings: { backgroundMode: m } }).background?.type !== "image"));
check("a hostile published name never reaches the config (traversal, wrong role, wrong type, markup, remote)", [
  { logo: "../logo.png" }, { logo: "logo.svg" }, { logo: "background.png" }, { logo: "logo.png\"onerror=\"x" }, { logo: "https://evil.test/logo.png" }, { logo: "./brand/logo.png" }, { logo: 5 }, { logo: null }, { logo: "LOGO.PNG" }, { logo: "logo.png/../x" },
].every((published) => buildBrandConfig({ published, settings: {} }).logo === null)
  && [{ background: "logo.png" }, { background: "background.gif" }, { background: "../background.png" }, { background: "background.png?x=1" }].every((published) => buildBrandConfig({ published, settings: { backgroundMode: "image" } }).background === null));
check("nothing published and nothing chosen gives nothing", (() => { const c = buildBrandConfig({ published: undefined, settings: undefined }); return c.logo === null && c.background === null; })());

// ---- merging into the generated site config ----
const deepFreeze = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === "object") deepFreeze(v); }); return Object.freeze(o); };
const base = () => deepFreeze({ schemaVersion: "nxq-business-v1", business: { name: "Oak Ridge" }, brand: { headline: "Hi", primaryCta: "Call" }, design: { themeKey: "midnight_blue", colorMode: "dark" }, services: [{ title: "a" }] });
check("with nothing to add the config comes back exactly as it was", (() => { const b = base(); return applyBrandConfig(b, { logo: null, background: null }) === b && applyBrandConfig(b, undefined) === b && applyBrandConfig(b, {}) === b; })());
check("a logo is added under brand and everything else is untouched; the original is not modified", (() => {
  const b = base(); const out = applyBrandConfig(b, { logo: { src: "./brand/logo.png", showName: true }, background: null });
  return out.brand.logo.src === "./brand/logo.png" && out.brand.headline === "Hi" && out.brand.primaryCta === "Call" && out.design === b.design && out.business === b.business && out.services === b.services && b.brand.logo === undefined;
})());
check("a background is added under design and everything else is untouched", (() => {
  const b = base(); const out = applyBrandConfig(b, { logo: null, background: { type: "style", style: "aurora" } });
  return out.design.background.style === "aurora" && out.design.themeKey === "midnight_blue" && out.design.colorMode === "dark" && out.brand === b.brand;
})());
check("both together work, and a config with no brand or design section still works", (() => {
  const out = applyBrandConfig({ business: { name: "x" } }, { logo: { src: "./brand/logo.png", showName: false }, background: { type: "style", style: "grid" } });
  return out.brand.logo.showName === false && out.design.background.style === "grid" && out.business.name === "x" && applyBrandConfig(null, { logo: { src: "./brand/logo.png" } }).brand.logo.src === "./brand/logo.png";
})());

// ---- cleaning up old files ----
check("only brand files this build did not write again are marked stale; everything else in the folder is left alone", (() => {
  const stale = staleBrandFiles(["logo.png", "logo.jpg", "background.webp", "background.png", "README.md", "work-01.jpg", "logo.svg", "../logo.png", "logo.png.exe", "LOGO.PNG", "logo", "", null, 5], ["logo.png", "background.webp"]);
  return JSON.stringify(stale.sort()) === JSON.stringify(["background.png", "logo.jpg"]);
})());
check("with nothing kept, every brand file is stale (a removed or hidden picture leaves no public copy); junk input is safe", JSON.stringify(staleBrandFiles(["logo.png", "background.jpg"], []).sort()) === JSON.stringify(["background.jpg", "logo.png"]) && staleBrandFiles(null, null).length === 0 && staleBrandFiles("x", "y").length === 0);

// ---- missing database function is 'no pictures'; real errors are not hidden ----
check("a missing function (migration not applied) is recognised; a real error inside the function is NOT hidden", isMissingBrandFunction({ code: "PGRST202" }) && isMissingBrandFunction({ message: "Could not find the function public.get_site_brand_for_build(target_client_id) in the schema cache" })
  && isMissingBrandFunction({ message: "function get_site_brand_for_build(uuid) does not exist" }) && !isMissingBrandFunction({ code: "42883" }) && !isMissingBrandFunction({ message: "permission denied" }) && !isMissingBrandFunction({ message: "function other_function does not exist" }) && !isMissingBrandFunction(null) && !isMissingBrandFunction(undefined));

// ---- the helper itself ----
const src = fs.readFileSync("supabase/functions/_shared/site-brand.mjs", "utf8");
check("the helper never logs, reads the environment or calls the network", !/console\./.test(src) && !/Deno\.env/.test(src) && !/process\.env/.test(src) && !/\bfetch\(/.test(src) && !/https?:\/\/[^\s"']*\//.test(src.replace(/\/\/.*$/gm, "")));

// ---- the parked patch ----
const patchPath = "docs/drafts/patches/15_builder_brand.patch";
const patch = fs.existsSync(patchPath) ? fs.readFileSync(patchPath, "utf8") : "";
const builder = fs.readFileSync("supabase/functions/build-business-website/index.ts", "utf8");
// Two states are valid: PARKED (the patch file exists and today's builder does not call the database function) and ADOPTED (the patch was applied on deploy day and removed; the builder itself carries the code).
const adopted = builder.includes("get_site_brand_for_build");
check("the parked builder patch exists, touches only the builder, and applies cleanly to today's builder (checked, not applied) - or it was adopted", adopted || patch.length > 0 && (patch.match(/^diff --git/gm) || []).length === 1 && /^diff --git a\/supabase\/functions\/build-business-website\/index\.ts/m.test(patch) && spawnSync("git", ["apply", "--check", patchPath], { encoding: "utf8" }).status === 0);
check("the builder either does NOT call the draft database function yet (parked), or calls it AND the patch file is gone (adopted)", adopted ? builder.includes("site-brand.mjs") && !fs.existsSync(patchPath) : !builder.includes("site-brand.mjs"));
const added = adopted ? builder : patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).join("\n");
const publisher = added.slice(added.indexOf("async function publishBrandPictures"), added.indexOf("async function processBuild") > 0 ? added.indexOf("async function processBuild") : undefined);
check("the patch reads through the draft function and treats 'function missing' as no pictures but any other error as a retry", /rpc\("get_site_brand_for_build"/.test(added) && /isMissingBrandFunction\(brandRes\.error\)\) return none/.test(added) && /could not be read, so the build will retry/.test(added));
check("every download and every delete is preceded by the pause and kill-switch check", (publisher.match(/await assertProviderMutationAllowed\(admin, job\)/g) || []).length >= 2 && publisher.indexOf("assertProviderMutationAllowed") < publisher.indexOf(".download(") && /for \(const stale of existing[\s\S]*assertProviderMutationAllowed[\s\S]*deleteRepoFile/.test(publisher));
check("a temporary download problem fails the build for a retry (it is not swallowed), and a permanent one is skipped and reported", /if \(download\.error \|\| !download\.data\) throw new Error/.test(publisher) && /notes\.push\(\{ file_id: row\.file_id, reason: "larger than 8 MB"/.test(publisher));
check("the real type and the safety-check fingerprint are verified before anything is committed", publisher.indexOf("imageKindFromBytes(bytes)") > 0 && publisher.indexOf("sha256Hex(bytes)") > publisher.indexOf("imageKindFromBytes(bytes)") && publisher.indexOf("upsertRepoFile") > publisher.indexOf("sha256Hex(bytes)") && /MAX_BRAND_PUBLISH_BYTES/.test(publisher));
check("files are committed only under brand/ and only with names from the helper; stale files are found only by the helper", /brand\/\$\{name\}/.test(publisher) && /const name = brandFileName\(role, kind\)/.test(publisher) && /staleBrandFiles\(\[file\.name\], Object\.values\(published\)\)/.test(publisher) && !/gallery\//.test(publisher));
check("the cleanup runs AFTER the loop, so an error in the loop can never delete a live picture", publisher.indexOf("listRepoDirectory") > publisher.indexOf("published[role] = name"));
check("both places that build the site config get the brand fields, and the step output reports them", (added.match(/applyBrandConfig\(buildSiteConfig\(/g) || []).length === 2 && /brand_pictures: brand\.published, brand_skipped: brand\.skipped/.test(added) && /const brand = await publishBrandPictures\(/.test(added));
check("the patch only adds code (no existing line of the builder is removed except the two config calls and the step output it extends)", adopted || (patch.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).length) <= 3);

// ---- the draft migration and README the patch waits for ----
const promotedSql = fs.readdirSync("supabase/migrations").filter((f) => /site_brand/.test(f));
const sqlPath = fs.existsSync("docs/drafts/migrations/15_site_brand.sql") ? "docs/drafts/migrations/15_site_brand.sql" : promotedSql.length ? `supabase/migrations/${promotedSql[0]}` : "";
const sql = sqlPath ? fs.readFileSync(sqlPath, "utf8") : "";
check("the draft migration defines the builder's read as service-role only, and the migration is a real migration only once the builder is adopted", /create or replace function public\.get_site_brand_for_build\(/.test(sql) && /grant execute on function public\.get_site_brand_for_build\(uuid\) to service_role;/.test(sql) && !/get_site_brand_for_build\(uuid\)[^;]*to authenticated/.test(sql)
  && (adopted ? promotedSql.length === 1 : promotedSql.length === 0));
check("the plan document says the builder, database and upload screen are NOT live", /NOT live/.test(fs.readFileSync("docs/BUSINESS_SITE_BRAND_PLAN.md", "utf8")));

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll site brand builder checks passed (offline).");
process.exit(failures ? 1 : 0);
