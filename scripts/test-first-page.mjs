// Offline test: the site opens fast because src/main.tsx stays tiny and asks for the page in the address right away (src/lib/firstPage.ts).
// Guards the three ways that gets lost without anybody noticing: a heavy import slips into the first file, the page list no longer matches App.tsx, or public pages start loading portal code.
import fs from "node:fs";
import path from "node:path";

let failures = 0;
function check(name, ok, detail = "") { if (ok) console.log(`PASS  ${name}`); else { failures += 1; console.log(`FAIL  ${name}${detail ? ` - ${detail}` : ""}`); } }
const read = (p) => fs.readFileSync(p, "utf8");
const main = read("src/main.tsx"), app = read("src/App.tsx"), first = read("src/lib/firstPage.ts");

// Everything a file pulls in with plain (not on-demand) imports, followed through our own files; packages are listed by name.
function reach(start) {
  const seen = new Set(), packages = new Set(), queue = [path.resolve(start)];
  while (queue.length) {
    const file = queue.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, from] of read(file).matchAll(/^(?:import|export)\s(?!type\b)(?:[^'";]*?\sfrom\s*)?["']([^"']+)["']/gm)) {
      if (!from.startsWith(".")) { packages.add(from); continue; }
      const base = path.resolve(path.dirname(file), from);
      const hit = [base, `${base}.ts`, `${base}.tsx`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (hit && /\.tsx?$/.test(hit)) queue.push(hit);
    }
  }
  return { files: [...seen].map((f) => path.relative("src", f)), packages: [...packages] };
}

const entry = reach("src/main.tsx");
check("the first file a visitor's browser runs pulls in no package at all (no React, no Supabase, no icons)", entry.packages.length === 0, entry.packages.join(", "));
check("the first file pulls in no page and no component", !entry.files.some((f) => /^(pages|components)\//.test(f)), entry.files.join(", "));
check("the check above can really see a heavy import (it finds Supabase behind the login page)", reach("src/pages/PortalLogin.tsx").packages.includes("@supabase/supabase-js"));
check("the app, its style and the page are all asked for at once, before anything waits", main.indexOf("loadFirstPage(path)") > 0 && main.indexOf("loadFirstPage(path)") < main.indexOf("await ") && main.indexOf("import('./App.tsx')") < main.indexOf("await "));
check("a slow page does not leave an empty screen: the loading message shows after a second", /Promise\.race\(\[firstPage, new Promise\(\(resolve\) => window\.setTimeout\(resolve, 1000\)\)\]\)/.test(main));

const shared = reach("src/App.tsx");
check("the app itself does not bring Supabase or portal code to public pages", !shared.packages.includes("@supabase/supabase-js") && !shared.files.some((f) => /PortalBar|QuickLinks|OwnerCommandCenter|OwnerProtectedRoute|ClientPortal/.test(f)), shared.files.join(", "));
for (const page of ["PublicHome", "PublicPlans", "PublicExamples", "PublicInfoPage", "PortalLanding", "NotFound"]) check(`${page} opens without the Supabase library`, !reach(`src/pages/${page}.tsx`).packages.includes("@supabase/supabase-js"));
check("email links that land on a public page are still read by the sign-in library", /access_token\|refresh_token\|code\|token_hash\|error/.test(main) && main.includes("import('./lib/supabaseClient')"));

// The list of first pages against the real routes.
const samples = { "/": "PublicHome", "/plans": "PublicPlans", "/examples": "PublicExamples", "/why": "PublicWhy", "/web-link": "PublicWebLink", "/about": "PublicInfoPage", "/contact": "PublicInfoPage", "/privacy": "PublicInfoPage", "/terms": "PublicInfoPage", "/portal": "PortalLanding",
  "/portal/login": "PortalLogin", "/portal/signup": "PortalSignup", "/store/demo": "PublicCommerceStorefront", "/store/demo/checkout": "PublicCommerceStorefront", "/book/demo": "PublicBookingRoute", "/shop": "PublicCommerceStorefront", "/shop/checkout": "PublicCommerceStorefront", "/book": "PublicBookingRoute",
  "/client": "ClientPortal", "/client/business": "ClientBusinessDashboard", "/client/commerce": "ClientCommerceDashboard", "/owner": "OwnerPortal" };
const loaders = Object.fromEntries([...first.matchAll(/^const (\w+) = \(\) => import\("([^"]+)"\)/gm)].map((m) => [m[1], m[2]]));
const list = [...first.matchAll(/^ {2}\[\/(.+)\/, \[(.+)\]\],$/gm)].map((m) => ({ route: new RegExp(m[1]), files: m[2].replace(/\b(\w+)\b(?=,|$)/g, (name) => (loaders[name] ? `import("${loaders[name]}")` : name)) }));
const pageFor = (address) => list.find(({ route }) => route.test(address))?.files ?? "";
check("the list was read", list.length >= 12, `${list.length} lines`);
for (const [address, page] of Object.entries(samples)) check(`${address} asks for ${page} right away, the page App.tsx shows there`, pageFor(address).includes(`/pages/${page}"`) && app.includes(`<${page}`), pageFor(address));
check("other addresses do not fetch the wrong page", pageFor("/store/request") === "" && pageFor("/store/checkout") === "" && pageFor("/nope") === "" && !pageFor("/client/billing").includes("/pages/") && !pageFor("/owner/billing").includes("/pages/"));
const portalParts = read("src/components/portalParts.ts"), ownerParts = read("src/components/ownerParts.ts");
for (const [, file, name] of app.matchAll(/named\((portalParts|ownerParts), "(\w+)"\)/g)) check(`${name} really is in ${file}.ts`, new RegExp(`export \\{ ${name} \\}`).test(file === "portalParts" ? portalParts : ownerParts));

if (failures) { console.log(`\n${failures} check(s) FAILED.`); process.exit(1); }
console.log("\nAll first page checks passed.");
