// The small part of the AI designer that the client's page needs too: the limits, and how a design becomes the look and the sections of a website. What the AI is asked stays in ai-designer.mjs.
export const LIMITS = Object.freeze({ words: 6000, likes: 1500, answer: 600, change: 800, questions: 3, designs: 3, rounds: 3, tries: 2, calls: 20, ideas: 3, idea_rounds: 3, fixes: 3, draw_cents: 400, change_cents: 80, spare_cents: 80, minutes: 80, passed: 9 }); // tries: how often one design may be asked for before it is given up; calls: the most AI calls one client's whole design may ever take (13 when everything is sent back once)
// A smaller plan has no About page: what was made for a page the site does not have goes on the home page instead, so nothing the client saw gets lost.
/** @param {any} design @param {string[] | null} pages */
export const planSections = (design, pages = null) => [...design.sections.map((s) => (!pages || pages.includes(s.page) ? s : { ...s, page: "home", after: "about" })), { kind: "closing", title: design.copy.closing_heading, text: design.copy.closing_text, button: design.copy.button }];
export function siteOptionsFrom(design) {
  const { recipe, order, logo_spot: spot, ...fields } = design.look;
  return { color_mode: recipe.mode, logo_spot: spot, site_style: "modern", design: { ...fields, sections: order, brand_color: "", recipe } };
}
