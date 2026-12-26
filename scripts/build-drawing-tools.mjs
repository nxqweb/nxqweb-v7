// Packs the artist's tools (scripts/drawing-room/tools.mjs with our own checks inside) into one file and writes it into supabase/functions/_shared/drawing-tools.mjs as text: the edge function hands it
// to the sealed room, where nothing of our code can be fetched. Run it after changing drawn-site.mjs, drawing-judge.mjs, design-check.mjs, site-ideas.mjs or the template's lead-form.js; test-drawn-sites fails when it was forgotten.
import { rolldown } from "rolldown";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const TOOLS_FILE = at("supabase/functions/_shared/drawing-tools.mjs");
export async function packTools() {
  const bundle = await rolldown({ input: at("scripts/drawing-room/tools.mjs"), platform: "node", transform: { define: { LEAD_FORM: JSON.stringify(readFileSync(at("templates/business-v2/lead-form.js"), "utf8")) } } });
  const { output } = await bundle.generate({ format: "esm", minify: true, codeSplitting: false }); await bundle.close();
  if (output.length !== 1) throw new Error("The tools have to be one file.");
  return output[0].code;
}
export const toolsModule = (code) => `// Made by scripts/build-drawing-tools.mjs. Do not change it by hand: change scripts/drawing-room/tools.mjs or the checks it uses, and run the script again.\nexport const DRAWING_TOOLS = ${JSON.stringify(code)};\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) { const code = await packTools(); writeFileSync(TOOLS_FILE, toolsModule(code)); console.log(`${TOOLS_FILE}: ${code.length} characters`); }
