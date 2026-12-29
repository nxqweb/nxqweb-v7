// Light or dark for the agency's own pages (public site, sign-in, client portal, owner pages). Until somebody picks one it is dark, the look with the glass panels (plain pages follow the device).
// Client stores and booking pages never use this: they have their own look.
export type Theme = "light" | "dark";

// Every agency page stands on the circuit artwork with clear glass panels on top (owner request, 2026-12-23). The front door (public pages and sign-in) is always dark;
// the client portal and owner pages ("work") start dark and have a light version. Client stores and booking pages keep the client's own look and never get it.
// To go back to plain cards everywhere, change "glass" to "plain". Nothing else has to change.
const agencyLook = "glass" as "glass" | "plain";
export function glassKind(path: string): "door" | "work" | null {
  if (agencyLook === "plain" || /^\/(store|book)(\/|$)/.test(path)) return null;
  return /^\/(client|owner|link)(\/|$)/.test(path) ? "work" : "door";
}

// A new name on purpose: the older "nxq-theme" value was written just by opening Settings, so it does not say what a person chose.
const themeKey = "nxq-look";

function savedTheme(): Theme | null {
  try {
    const saved = window.localStorage.getItem(themeKey);
    return saved === "light" || saved === "dark" ? saved : null;
  } catch { return null; }
}

export function currentTheme(): Theme {
  return savedTheme() ?? (agencyLook === "glass" || window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}

function show(theme: Theme) {
  const glass = glassKind(window.location.pathname);
  document.body.dataset.nxqTheme = glass === "door" ? "dark" : theme;
  if (glass) document.body.dataset.nxqGlass = glass;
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
