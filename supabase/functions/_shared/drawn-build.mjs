// For the builder: a client's finished drawing as the files of their website. Checked once more here, because this is the last moment before it becomes a real page.
import { checkDrawing, drawnDocument, drawnFiles, isDark, pagesStyle, siteFacts } from "./drawn-site.mjs";

// The template's own words for the title and the description: static-seo.mjs finds them and puts the real ones there, together with the share tags and the business facts.
const TITLE = "Terium-Business Site"; const DESCRIPTION = "Local business website managed by Terium Web.";
// What build-business-website keeps in the plan. The files themselves stay in the database.
export const drawnPlan = (made) => ({ v: 1, idea: made.idea, look: made.look, mode: isDark(made.look) ? "dark" : "light" });
export function drawnSite(files, { parse, services = [] }) {
  const { problems, nodes, look } = checkDrawing(files, { parse, services });
  if (problems.length || !look) throw new Error(`The client's drawing did not pass the check: ${problems[0] ?? "no look"}`);
  return {
    look, files: drawnFiles(files, look), pagesStyle: pagesStyle(files, look),
    home: (config, { pageIds, parts, talksTo }) => drawnDocument(files, nodes, siteFacts(config, { pageIds, parts }), { look, talksTo, title: TITLE, description: DESCRIPTION }),
  };
}
