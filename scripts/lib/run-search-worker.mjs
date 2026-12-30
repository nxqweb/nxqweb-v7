// Starts scripts/lib/search-worker-harness.mjs in Deno with a list of scenarios and gives back what every step did, by scenario name.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function runSearchScenarios(scenarios) {
  const harness = path.resolve("scripts/lib/search-worker-harness.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "search-run-"));
  const map = path.join(dir, "import-map.json");
  fs.writeFileSync(map, JSON.stringify({ imports: { "npm:@supabase/supabase-js@2": `${pathToFileURL(harness).href}?database` } }));
  const deno = path.resolve("node_modules/.bin", process.platform === "win32" ? "deno.cmd" : "deno");
  const run = spawnSync(deno, ["run", "--no-config", "--node-modules-dir=manual", "--no-check", "--allow-env", "--allow-read", `--import-map=${map}`, harness, JSON.stringify(scenarios)], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  fs.rmSync(dir, { recursive: true, force: true });
  const lines = (run.stdout || "").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line));
  return { results: new Map(lines.map((item) => [item.name, item.runs])), stderr: (run.stderr || "").slice(0, 900) };
}
