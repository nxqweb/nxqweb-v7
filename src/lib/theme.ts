// Light or dark for the agency's own pages (public site, sign-in, client portal, owner pages). Until somebody picks one, the page follows the device.
// Client stores and booking pages never use this: they have their own look.
export type Theme = "light" | "dark";

// The front door (public pages and sign-in) stands on the circuit artwork with clear glass panels on top (owner request, 2026-12-23), so it is always dark.
// To go back to the plain light or dark pages there, change "glass" to "plain". Nothing else has to change.
const frontDoorLook = "glass" as "glass" | "plain";
export function onGlass(path: string) { return frontDoorLook === "glass" && !/^\/(client|owner|store|book)(\/|$)/.test(path); }

// A new name on purpose: the older "nxq-theme" value was written just by opening Settings, so it does not say what a person chose.
const themeKey = "nxq-look";

function savedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(themeKey);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch { return null; }
}

export function currentTheme(): Theme {
  return savedTheme() ?? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function show(theme: Theme) {
  const glass = onGlass(window.location.pathname);
  document.body.dataset.nxqTheme = glass ? "dark" : theme;
  if (glass) document.body.dataset.nxqGlass = "";
}

export function chooseTheme(theme: Theme) {
  try { window.localStorage.setItem(themeKey, theme); } catch { /* private browsing: the choice lasts for this page */ }
  show(theme);
}

// Called once before the first paint. Keeps following the device while nothing is chosen.
export function startTheme() {
  document.documentElement.dataset.ui = "agency";
  show(currentTheme());
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => { if (!savedTheme()) show(currentTheme()); });
}
