// Light or dark for the agency's own pages (public site, sign-in, client portal, owner pages). Until somebody picks one, the page follows the device.
// Client stores and booking pages never use this: they have their own look.
export type Theme = "light" | "dark";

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

function show(theme: Theme) { document.body.dataset.nxqTheme = theme; }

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
