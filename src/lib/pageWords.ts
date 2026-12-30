// The words of a page inside its first file, for readers that never run scripts: many AI assistants, link previews and simple search robots.
// They sit inside #root, hidden for everybody who has scripts, and React replaces them the moment the real page opens. They must always say what the real page says:
// the build takes them from the pages themselves (scripts/lib/public-page-words.ts) and stores and booking pages take them from the same public data the page shows.
// Pure text work, no imports: the build, the store step at the edge (netlify/edge-functions/public-words.ts) and offline tests all use this file.
export const safe = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const start = "<!--words-->";
const end = "<!--/words-->";
const style = `<style>.nxq-words{display:none}</style><noscript><style>.nxq-words{display:block;max-width:44rem;margin:0 auto;padding:1.5rem;font:1rem/1.6 system-ui,sans-serif}</style></noscript>`;

export type PageWords = { title: string; description: string; words: string; head?: string };

function swap(html: string, part: RegExp, text: string): string {
  if (!part.test(html)) throw new Error(`index.html changed: ${part} was not found.`);
  return html.replace(part, () => text);
}

// Works on the plain index.html and on one that already carries another page's words (a store address is answered with the home page's file).
export function putWords(shell: string, page: PageWords): string {
  let html = swap(shell, /<title>[^<]*<\/title>/, `<title>${safe(page.title)}</title>`);
  html = swap(html, /<meta\s+name="description"\s+content="[^"]*"\s*\/>/, `<meta name="description" content="${safe(page.description)}" />`);
  html = swap(html, /<div id="root">(?:<!--words-->[\s\S]*?<!--\/words-->)?<\/div>/, page.words
    ? `<div id="root">${start}<div class="nxq-words">${page.words.split("<!--").join("&lt;!--")}</div>${end}</div>`
    : `<div id="root"></div>`);
  html = html.replace(/<!--head-->[\s\S]*?<!--\/head-->/, ""); // another page's share text and main address must not stay behind
  const head = `${page.words ? style : ""}${page.head ?? ""}`;
  return head ? swap(html, /<\/head>/, `<!--head-->${head}<!--/head--></head>`) : html;
}

// ---------- a finished page (React's own output) boiled down to headings, paragraphs, lists and links
const skipped = new Set(["svg", "nav", "header", "footer", "form", "button", "select", "textarea", "label", "script", "style", "noscript", "template", "iframe", "video", "canvas"]);
const single = new Set(["br", "hr", "img", "input", "link", "meta", "source", "wbr", "area", "col", "embed", "track"]);
const inline = new Set(["a", "span", "strong", "b", "em", "i", "small", "abbr", "code", "mark", "time", "sup", "sub", "u", "s"]);
const kept: Record<string, string> = { h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h4", h6: "h4", li: "li", th: "th", td: "td" };
const frame = new Set(["table", "tr"]); // passed on as they are, so a comparison table stays a table
type Run = { text: string; link: number };

export function wordsFromMarkup(markup: string): string {
  const open: { tag: string; hidden: boolean; link: number }[] = [];
  const links: string[] = [];
  const blocks: { tag: string; runs: Run[] }[] = [];
  let runs: Run[] = [];
  const top = () => open[open.length - 1];
  const flush = () => {
    if (runs.some((run) => run.text.trim())) {
      const holder = [...open].reverse().find((item) => kept[item.tag]);
      blocks.push({ tag: holder ? kept[holder.tag] : "p", runs });
    }
    runs = [];
  };
  for (const [piece, closing, name, attributes] of markup.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+/g)) {
    if (piece.startsWith("<!--")) continue;
    if (!name) { if (!top()?.hidden) runs.push({ text: piece, link: top()?.link ?? -1 }); continue; }
    const tag = name.toLowerCase();
    if (single.has(tag)) { if (tag === "br") runs.push({ text: " ", link: -1 }); continue; }
    if (closing) {
      if (!inline.has(tag)) flush(); // the text still belongs to the block that is closing
      const at = open.map((item) => item.tag).lastIndexOf(tag);
      if (at >= 0) {
        if (frame.has(tag) && !open[at].hidden) blocks.push({ tag: `/${tag}`, runs: [] });
        open.length = at;
      }
      if (inline.has(tag)) runs.push({ text: " ", link: -1 });
      continue;
    }
    if (!inline.has(tag)) flush();
    const hidden = Boolean(top()?.hidden) || skipped.has(tag) || /\saria-hidden="true"|\shidden(?:=|\s|$)|\sdata-not-words|display:\s*none/.test(attributes);
    const href = tag === "a" ? /\shref="((?:https:\/\/|mailto:|\/)[^"]*)"/.exec(attributes)?.[1] : undefined;
    if (href) links.push(href);
    if (frame.has(tag) && !hidden) blocks.push({ tag, runs: [] });
    open.push({ tag, hidden, link: href ? links.length - 1 : top()?.link ?? -1 });
  }
  flush();
  // A whole card can be one link: only its last line becomes the link, the rest stays plain text.
  const last = new Map<number, Run>();
  for (const block of blocks) for (const run of block.runs) if (run.link >= 0 && run.text.trim()) last.set(run.link, run);
  let html = "";
  let list = false;
  const seen = new Set<string>();
  for (const block of blocks) {
    const text = !block.runs.length ? "" : block.runs.map((run) => (run.link >= 0 && last.get(run.link) === run ? `<a href="${links[run.link]}">${run.text.trim()}</a> ` : run.text)).join("").replace(/\s+/g, " ").replace(/ ([.,!?;:])/g, "$1").trim();
    const line = block.runs.length ? `<${block.tag}>${text}</${block.tag}>` : `<${block.tag}>`;
    // The same small label on every card, a menu that repeats the headings above it, or a bare step number.
    if (/^(p|h\d)$/.test(block.tag) && (seen.has(line) || /^\d{1,2}$/.test(text))) continue;
    seen.add(line);
    if (block.tag === "li" && !list) html += "<ul>";
    if (block.tag !== "li" && list) html += "</ul>";
    list = block.tag === "li";
    html += line;
  }
  return list ? `${html}</ul>` : html;
}
