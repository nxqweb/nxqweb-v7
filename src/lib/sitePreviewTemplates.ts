// The REAL client-site template, as text, for the live preview. Its own file so the pure code in sitePreview.ts stays testable outside the browser build, and so the template text is only
// downloaded when a client opens the setup wizard (SitePreview.tsx is loaded on demand).
import home from "../../templates/business-v2/index.html?raw";
import services from "../../templates/business-v2/services.html?raw";
import about from "../../templates/business-v2/about.html?raw";
import contact from "../../templates/business-v2/contact.html?raw";
import styles from "../../templates/business-v2/styles.css?raw";
import design from "../../templates/business-v2/design.css?raw";
import a11y from "../../templates/business-v2/a11y.css?raw";
import sections from "../../templates/business-v2/sections.css?raw";
import scene from "../../templates/business-v2/scenes/scene.css?raw";
import type { PreviewTemplate } from "./sitePreview";

const fontFiles = import.meta.glob<string>("../../templates/business-v2/fonts/*.woff2", { eager: true, query: "?url", import: "default" });
const fonts = Object.fromEntries(Object.entries(fontFiles).map(([path, url]) => [path.split("/").pop() ?? path, url]));

export const previewTemplate: PreviewTemplate = { pages: { home, services, about, contact }, styles, design, a11y, fonts, scene, sections };
