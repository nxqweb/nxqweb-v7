// A home page the AI drew from zero: what it may be made of, the check it has to pass, and how our own parts (phone, form, photos, menu) are put into it.
//
// The AI hands over a few small files: page.html (what goes inside <body>), style.css, one to five .js files, fonts, look.json. Nothing in them is trusted:
//  * page.html is read with a strict little reader and written out again from what was understood. Only the tags and attributes listed here exist.
//  * every .js file is parsed, and every name it uses has to be on a list. No network, no storage, no other pages, no reaching out of the page, no code made from text.
//  * style.css may only load the fonts that came along.
//  * the page also gets its own content policy, so even code that slipped through could only talk to our own form.
// Anything this file does not understand is turned down. The same file runs in the AI's sealed room (scripts/build-drawing-tools.mjs packs it), so the AI can check its own work, and again on
// our side before anything is kept and once more before anything is built. Pure functions; the JavaScript reader (acorn's parse) is passed in.

export const DRAWN_LIMITS = Object.freeze({ page: 60_000, css: 70_000, js: 180_000, scripts: 5, fonts: 10, font: 90_000, licence: 60_000, total: 750_000 });
const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
const text = (value, max = 400) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const set = (words) => new Set(words.split(/\s+/).filter(Boolean));

// ---- page.html ----
const SVG = set("svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop clipPath mask pattern text tspan textPath use symbol filter feGaussianBlur feOffset feMerge feMergeNode feColorMatrix feTurbulence feDisplacementMap feComposite feBlend feFlood");
const HTML = set("header main footer section article aside nav div span p h1 h2 h3 h4 ul ol li dl dt dd a button canvas figure figcaption blockquote strong em small b i s u q cite time address table thead tbody tr th td caption details summary label input output progress meter abbr sup sub mark hr br wbr");
const VOID = set("input hr br wbr");
const ATTRIBUTES = set(`class id role tabindex hidden lang dir title style for type value min max step checked name width height open colspan rowspan scope datetime disabled
  viewBox preserveAspectRatio d x y x1 x2 y1 y2 cx cy r rx ry fx fy dx dy points transform fill fill-opacity fill-rule stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity stroke-miterlimit
  opacity offset stop-color stop-opacity gradientUnits gradientTransform spreadMethod clip-path clip-rule clipPathUnits mask maskUnits maskContentUnits patternUnits patternTransform patternContentUnits vector-effect pathLength
  filter filterUnits primitiveUnits in in2 result mode stdDeviation values baseFrequency numOctaves seed stitchTiles scale xChannelSelector yChannelSelector operator k1 k2 k3 k4 flood-color flood-opacity
  text-anchor dominant-baseline font-family font-size font-weight font-style letter-spacing textLength lengthAdjust startOffset focusable`);
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", middot: "\u00b7", ndash: "\u2013", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201c", rdquo: "\u201d", hellip: "\u2026", times: "\u00d7", copy: "\u00a9", rarr: "\u2192", larr: "\u2190", deg: "\u00b0" };
const PAGE_LINK = /^(?:#[A-Za-z][\w-]*|\.\/(?:index|services|about|contact)\.html(?:#[A-Za-z][\w-]*)?)$/;
const ID = /^[A-Za-z][\w-]{0,60}$/;
// The places we fill in, marked data-put="phone" and so on. The AI decides where they stand and how they look; what is in them always comes from the client's own details.
export const SLOTS = Object.freeze({
  nav: "the menu: we put one link per page in it", phone: "on a link: the phone number", email: "on a link: the email address", area: "where they work", logo: "their logo picture; without one, what you put inside stays",
  form: "the contact form", photos: "their own photos; the whole element is left out while there are none", reviews: "their own reviews; left out while there are none", links: "their other pages, such as Instagram; left out while there are none",
  legal: "privacy, terms and accessibility", service: "on a link, with data-name=\"the exact service name\": that service's own page", shop: "on a link: their store; left out without one", book: "on a link: their booking page; left out without one",
});

function decode(raw) {
  let bad = "";
  const out = raw.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);?/gi, (whole, name) => {
    if (!whole.endsWith(";")) { bad ||= whole; return whole; }
    if (name[0] === "#") { const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1)); if (code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)) return String.fromCodePoint(code); }
    if (Object.hasOwn(NAMED, name)) return NAMED[name];
    bad ||= whole; return "";
  });
  return { out, bad };
}
// Reads a small, strict kind of HTML: lower-case known tags, double-quoted attributes, everything closed. Returns { nodes, problems }.
export function readPage(source) {
  const problems = []; const top = { tag: "", attrs: {}, children: [] }; const open = [top]; let at = 0; let svg = 0;
  const src = String(source ?? "").replace(/<!--[\s\S]*?-->/g, "").replace(/\r/g, "");
  const wrong = (message) => { problems.push(message); };
  const line = () => src.slice(0, at).split("\n").length;
  while (at < src.length && problems.length < 12) {
    if (src[at] !== "<") {
      const end = src.indexOf("<", at); const piece = src.slice(at, end < 0 ? src.length : end); const { out, bad } = decode(piece);
      if (bad) wrong(`page.html line ${line()}: "${bad}" is not a character name this reader knows. Type the character itself, and write a plain & as &amp;.`);
      open.at(-1).children.push(out); at += piece.length; continue;
    }
    const close = /^<\/([A-Za-z][\w]*)\s*>/.exec(src.slice(at, at + 80));
    if (close) {
      if (open.length < 2 || open.at(-1).tag !== close[1]) { wrong(`page.html line ${line()}: </${close[1]}> closes nothing here (open: ${open.at(-1).tag || "nothing"}).`); return { nodes: top.children, problems }; }
      if (open.pop().tag === "svg") svg -= 1;
      at += close[0].length; continue;
    }
    const start = /^<([A-Za-z][\w]*)((?:\s+[A-Za-z][\w:-]*(?:="[^"<>]*")?)*)\s*(\/?)>/.exec(src.slice(at));
    if (!start) { wrong(`page.html line ${line()}: "${src.slice(at, at + 40).replace(/\s+/g, " ")}" could not be read. Write plain tags with double quotes, and < and > in words as &lt; and &gt;.`); return { nodes: top.children, problems }; }
    const [whole, tag, list, slash] = start; const inSvg = svg > 0 || tag === "svg";
    if (!(inSvg ? SVG : HTML).has(tag)) wrong(`page.html line ${line()}: <${tag}> is not allowed${inSvg ? " inside a drawing" : ""}.`);
    const attrs = {};
    for (const [, name, value = ""] of list.matchAll(/([A-Za-z][\w:-]*)(?:="([^"]*)")?/g)) {
      const read = decode(value); const v = read.out; let ok = ATTRIBUTES.has(name) || /^aria-[a-z]+$/.test(name) || /^data-[a-z][a-z0-9-]*$/.test(name);
      if (name === "href") ok = tag === "a" ? PAGE_LINK.test(v) : ["use", "textPath", "linearGradient", "radialGradient", "pattern"].includes(tag) && /^#[A-Za-z][\w-]*$/.test(v);
      if (name === "type") ok = tag === "input" ? ["range", "checkbox", "radio"].includes(v) : tag === "button" && v === "button";
      if (name === "id") ok = ID.test(v) && !/^(?:nxq|contact$)/i.test(v);
      if (/^data-nxq/.test(name)) ok = false;
      if (read.bad) ok = false;
      if (v && styleTrouble(v)) ok = false;
      if (!ok) wrong(`page.html line ${line()}: ${name}="${v.slice(0, 40)}" is not allowed on <${tag}>.${name === "href" ? " Links go to #a-place-on-this-page or ./services.html, ./about.html, ./contact.html; phone, email, shop and booking links are slots." : ""}`);
      if (Object.hasOwn(attrs, name)) wrong(`page.html line ${line()}: ${name} is there twice.`);
      attrs[name] = v;
    }
    if (tag === "input" && !attrs.type) wrong(`page.html line ${line()}: an <input> has to be a range, checkbox or radio. The contact form is a slot.`);
    if (tag === "button") attrs.type = "button";
    const node = { tag, attrs, children: [] }; open.at(-1).children.push(node); at += whole.length;
    if (VOID.has(tag) || (slash && inSvg)) continue;
    if (slash) wrong(`page.html line ${line()}: <${tag}/> has to be closed with </${tag}>.`);
    open.push(node); if (tag === "svg") svg += 1;
  }
  if (!problems.length && open.length > 1) wrong(`page.html: <${open.at(-1).tag}> is never closed.`);
  return { nodes: top.children, problems };
}
const escape = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const quote = (value) => escape(value).replace(/"/g, "&quot;");
export function writePage(nodes) {
  return nodes.map((n) => {
    if (typeof n === "string") return escape(n);
    const start = `<${n.tag}${Object.entries(n.attrs).map(([k, v]) => (v === "" ? ` ${k}` : ` ${k}="${quote(v)}"`)).join("")}`;
    return VOID.has(n.tag) ? `${start}>` : `${start}>${writePage(n.children)}</${n.tag}>`;
  }).join("");
}
function* walk(nodes) { for (const n of nodes) if (typeof n !== "string") { yield n; yield* walk(n.children); } }
const inside = (nodes) => nodes.map((n) => (typeof n === "string" ? n : ["p", "div", "li", "h1", "h2", "h3", "h4", "section", "dt", "dd", "figcaption", "a", "button", "td", "th", "blockquote", "text", "header", "footer", "nav"].includes(n.tag) ? `\n${inside(n.children)}\n` : inside(n.children))).join("");
// Every piece of text a visitor can read or hear, one per block.
export function pageTexts(nodes) {
  const said = [...walk(nodes)].flatMap((n) => [n.attrs["aria-label"], n.attrs.title]).filter(Boolean);
  return [...inside(nodes).split("\n"), ...said].map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
}

// ---- style.css ----
const FONT_FILE = /^[a-z0-9][a-z0-9-]{1,70}\.woff2$/;
// Also used on style attributes and on what the scripts say: nothing may be loaded from anywhere but a font file that came along.
function styleTrouble(css, fonts = []) {
  if (/\\/.test(css)) return "a backslash (type the character itself)";
  const word = /@import|@charset|@namespace|@document|expression\s*\(|image-set\s*\(|\bsrc\s*\(|javascript:|https?:|<\/|(?<![-\w])behavior\s*:|-moz-binding/i.exec(css); if (word) return word[0];
  for (const [whole, target] of css.matchAll(/url\s*\(\s*(?:"([^"]*)"|'[^']*'|[^)"']*)?\s*\)?/gi)) {
    const plain = (target ?? whole.replace(/^url\s*\(\s*'?|'?\s*\)?$/gi, "")).trim();
    if (!/^#[A-Za-z][\w-]*$/.test(plain) && !fonts.includes(plain.replace(/^\.\//, ""))) return whole.slice(0, 60);
  }
  return "";
}
function cssProblems(css, fonts) {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, " "); const trouble = styleTrouble(plain, fonts); const problems = trouble ? [`style.css: ${trouble} is not allowed. It may only load the fonts that come along, as url("./name.woff2").`] : [];
  if (!/prefers-reduced-motion/.test(plain) && /@keyframes|animation|transition/.test(plain)) problems.push("style.css moves things but has no @media (prefers-reduced-motion: reduce).");
  if (!/:focus-visible/.test(plain)) problems.push("style.css has no :focus-visible look for people who use a keyboard.");
  return problems;
}

// ---- the .js files ----
const GLOBALS = set(`undefined NaN Infinity isNaN isFinite parseInt parseFloat Math Number String Boolean Array Object Map Set WeakMap WeakSet Symbol Date JSON Promise Error TypeError RangeError RegExp BigInt Intl
  Float32Array Float64Array Uint8Array Uint8ClampedArray Uint16Array Uint32Array Int8Array Int16Array Int32Array ArrayBuffer DataView structuredClone queueMicrotask console performance
  requestAnimationFrame cancelAnimationFrame requestIdleCallback cancelIdleCallback setTimeout clearTimeout setInterval clearInterval matchMedia getComputedStyle innerWidth innerHeight devicePixelRatio scrollX scrollY scrollTo scrollBy addEventListener removeEventListener visualViewport
  IntersectionObserver ResizeObserver Path2D OffscreenCanvas ImageData DOMMatrix DOMPoint DOMRect createImageBitmap CSS arguments`);
const DOCUMENT = set("querySelector querySelectorAll getElementById getElementsByClassName createElement createElementNS createTextNode createDocumentFragment documentElement body fonts hidden visibilityState activeElement addEventListener removeEventListener timeline elementFromPoint");
// Names that lead out of the page, to the network, to storage, or to code made from text. Not allowed anywhere, not even as a word of its own in quotes.
const NEVER = set(`constructor __proto__ prototype __defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__ getPrototypeOf setPrototypeOf defineProperty defineProperties getOwnPropertyDescriptor getOwnPropertyDescriptors getOwnPropertyNames Reflect Proxy
  fetch XMLHttpRequest WebSocket WebSocketStream EventSource WebTransport RTCPeerConnection sendBeacon serviceWorker Worker SharedWorker importScripts Image Audio FontFace eval Function globalThis self defaultView ownerDocument contentWindow contentDocument parentWindow frames frameElement opener
  cookie cookieStore localStorage sessionStorage indexedDB caches location navigate navigation navigator history open postMessage innerHTML outerHTML insertAdjacentHTML setHTML setHTMLUnsafe parseHTMLUnsafe write writeln createContextualFragment DOMParser
  srcdoc src srcset href action formAction ping poster submit requestSubmit credentials clipboard geolocation mediaDevices execCommand adoptedStyleSheets styleSheets insertRule replaceSync baseURI documentURI URL referrer fromCharCode fromCodePoint getRootNode attachShadow shadowRoot
  setAttributeNS setAttributeNode attributes getAttributeNode addModule audioWorklet paintWorklet print alert confirm prompt atob btoa`);
const MADE = set("canvas div span p button i b em strong small ul ol li figure figcaption");
const SVG_SPACE = "http://www.w3.org/2000/svg";
const child = (node) => Object.entries(node).filter(([key]) => !["type", "start", "end", "loc", "raw", "regex"].includes(key)).flatMap(([key, value]) => (Array.isArray(value) ? value.map((v) => [key, v]) : [[key, value]])).filter(([, v]) => v && typeof v.type === "string");
const isFunction = (node) => /Function/.test(node.type);
function namesIn(pattern, out = []) {
  if (!pattern) return out;
  if (pattern.type === "Identifier") out.push(pattern.name);
  else if (pattern.type === "ObjectPattern") pattern.properties.forEach((p) => namesIn(p.type === "RestElement" ? p.argument : p.value, out));
  else if (pattern.type === "ArrayPattern") pattern.elements.forEach((p) => namesIn(p, out));
  else if (pattern.type === "AssignmentPattern") namesIn(pattern.left, out);
  else if (pattern.type === "RestElement") namesIn(pattern.argument, out);
  return out;
}
function scriptProblems(file, source, parse, files) {
  let tree; try { tree = parse(source, { ecmaVersion: 2022, sourceType: "module", locations: true }); } catch (error) { return { problems: [`${file}: ${text(error?.message, 160) || "could not be read"}.`], said: [], imports: [] }; }
  const problems = []; const said = []; const imports = []; const uses = [];
  const no = (node, message) => { if (problems.length < 12) problems.push(`${file} line ${node.loc.start.line}: ${message}`); };
  const word = (node, value) => {
    if (NEVER.has(value.trim())) no(node, `the word "${value.trim()}" is not allowed in quotes.`);
    const plain = value.replaceAll(SVG_SPACE, "");
    if (/(?:https?|wss?|data|blob|file|javascript)\s*:|^\s*\/\/\s*\w+\.\w|\burl\s*\(\s*(?!#)|@import|image-set/i.test(plain)) no(node, `"${value.slice(0, 40)}" points outside the page. A script may load nothing.`);
    if (value.includes(" ") && /\p{L}{3}/u.test(value)) said.push(value);
  };
  const key = (node, name) => { if (NEVER.has(name)) no(node, `.${name} is not allowed.`); };
  const inOrder = (scopes, name) => scopes.some((s) => s.has(name));
  (function visit(node, parent, slot, scopes, own) {
    let here = scopes; let mine = own;
    if (node.type === "Program") { mine = new Set(); here = [mine]; }
    else if (isFunction(node)) {
      if (node.type === "FunctionDeclaration" && node.id) scopes[0].add(node.id.name);
      mine = new Set(node.type === "FunctionExpression" && node.id ? [node.id.name] : []); node.params.forEach((p) => namesIn(p).forEach((n) => mine.add(n))); here = [mine, ...scopes];
    } else if (/^(?:BlockStatement|ForStatement|ForInStatement|ForOfStatement|SwitchStatement|CatchClause|StaticBlock)$/.test(node.type) && !(node.type === "BlockStatement" && isFunction(parent))) { here = [new Set(node.type === "CatchClause" ? namesIn(node.param) : []), ...scopes]; if (node.type === "StaticBlock") mine = here[0]; }
    else if (node.type === "ClassDeclaration") scopes[0].add(node.id.name);
    else if (node.type === "ClassExpression" && node.id) here = [new Set([node.id.name]), ...scopes];
    else if (node.type === "VariableDeclaration") node.declarations.forEach((d) => namesIn(d.id).forEach((n) => (node.kind === "var" ? mine : scopes[0]).add(n)));

    if (node.type === "ImportDeclaration") {
      const from = String(node.source.value); const name = from.replace(/^\.\//, ""); if (!from.startsWith("./") || !files.includes(name)) no(node, `import "${from.slice(0, 40)}" is not one of your own files.`); else imports.push(name);
      node.specifiers.forEach((s) => scopes[0].add(s.local.name)); return;
    }
    if (/^Export(?:All|Named)Declaration$/.test(node.type) && node.source) { no(node, "export from another file is not allowed. Import it first."); return; }
    if (node.type === "ExportNamedDeclaration" && node.specifiers.length) { node.specifiers.forEach((s) => uses.push([s.local, s.local.name, scopes, null])); return; }
    if (node.type === "ImportExpression" || node.type === "MetaProperty" && node.meta.name === "import") no(node, "import() and import.meta are not allowed.");
    if (node.type === "DebuggerStatement") no(node, "debugger is not allowed.");
    if (node.type === "Literal" && typeof node.value === "string") word(node, node.value);
    if (node.type === "TemplateLiteral") node.quasis.forEach((q, i) => { const next = node.expressions[i]; const own = next?.type === "CallExpression" && next.callee.property?.name === "toDataURL"; word(q, own ? (q.value.cooked ?? "").replace(/\burl\(["']?$/, "") : q.value.cooked ?? ""); }); // a picture the page drew itself may be used as a background
    if (node.type === "Identifier" || node.type === "PrivateIdentifier") {
      const property = (slot === "property" && parent.type === "MemberExpression" && !parent.computed) || (slot === "key" && !parent.computed); const label = slot === "label";
      if (property) key(node, node.name);
      else if (!label && node.type === "Identifier") uses.push([node, node.name, here, parent, slot]);
    }
    if (node.type === "MemberExpression" && node.computed) {
      const p = node.property; let glued = p.type === "TemplateLiteral"; const look = (n) => { if (n.type === "Literal" && typeof n.value === "string" || n.type === "TemplateLiteral") glued = true; if (["BinaryExpression", "ConditionalExpression", "LogicalExpression"].includes(n.type)) child(n).forEach(([, c]) => look(c)); };
      if (p.type === "BinaryExpression") look(p); if (glued) no(node, "a name in [ ] may not be put together from pieces of text. Use a list or a Map.");
      if (node.object.type === "Identifier" && ["document", "window"].includes(node.object.name)) no(node, `${node.object.name}[ ] is not allowed.`);
    }
    if (node.type === "CallExpression") {
      const name = node.callee.type === "MemberExpression" && !node.callee.computed ? node.callee.property.name : node.callee.name; const [first, second] = node.arguments;
      const literal = (a) => (a?.type === "Literal" && typeof a.value === "string" ? a.value : null);
      if (["setAttribute", "toggleAttribute", "removeAttribute"].includes(name)) { const what = literal(first); if (what === null || !(/^(?:aria|data)-(?!nxq)[a-z-]+$/.test(what) || (ATTRIBUTES.has(what) && !["id", "type", "name"].includes(what)))) no(node, `${name} needs the attribute's name in quotes, and one that is allowed in page.html.`); }
      if (name === "createElement" && !MADE.has(literal(first))) no(node, `createElement may only make ${[...MADE].join(", ")}.`);
      if (name === "createElementNS" && !(literal(first) === SVG_SPACE && SVG.has(literal(second)))) no(node, "createElementNS may only make the drawing tags allowed in page.html.");
      if (["setTimeout", "setInterval"].includes(name) && !/Function|Identifier|MemberExpression|CallExpression/.test(first?.type ?? "")) no(node, `${name} needs a function.`);
    }
    for (const [k, c] of child(node)) if (!(node.type === "ExportSpecifier")) visit(c, node, k, here, mine);
  })(tree, null, "", [], null);
  // names are looked up at the end, when everything that is made further down is known too
  for (const [node, name, scopes, parent, slot] of uses) {
    if (inOrder(scopes, name)) continue;
    if (name === "document" || name === "window") {
      const member = parent?.type === "MemberExpression" && slot === "object" && !parent.computed ? parent.property.name : ""; if (parent?.type === "MemberExpression" && parent.computed) continue;
      if (parent?.type === "UnaryExpression" || (name === "document" && parent?.type !== "MemberExpression")) continue; // document handed on: what leads out of it is on the list of names that are never allowed
      if (!(name === "document" ? DOCUMENT : GLOBALS).has(member)) no(node, member ? `${name}.${member} is not allowed.` : `${name} may only be used as ${name}.something.`);
    } else if (NEVER.has(name)) no(node, `${name} is not allowed.`);
    else if (!GLOBALS.has(name)) no(node, `${name} is not made anywhere in this file and is not on the list of names a drawing may use.`);
  }
  return { problems, said, imports };
}

// ---- look.json: what the other pages, search engines and the "too close" check need to know ----
const HEX = /^#[0-9a-f]{6}$/i;
export const COLOR_NAMES = Object.freeze(["paper", "ink", "accent", "button", "button_text"]);
const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export function readLook(value) {
  let raw = value; if (typeof value === "string") { try { raw = JSON.parse(value); } catch { return { look: null, problems: ["look.json could not be read."] }; } }
  const r = record(raw); const colors = record(r.colors); const problems = []; const font = (v) => (/^[A-Za-z0-9 ]{2,40}$/.test(v ?? "") ? v : "");
  const look = { title: text(r.title, 65), description: text(r.description, 165), colors: Object.fromEntries(COLOR_NAMES.map((n) => [n, HEX.test(colors[n] ?? "") ? colors[n].toLowerCase() : ""])), heading_font: font(r.heading_font), body_font: font(r.body_font) };
  if (look.title.length < 10 || look.description.length < 50 || /[<>]/.test(look.title + look.description)) problems.push("look.json needs a title (10 to 65 characters) and a description (50 to 165).");
  if (!look.heading_font || !look.body_font) problems.push("look.json needs heading_font and body_font, the names used in style.css.");
  if (Object.values(look.colors).some((c) => !c)) problems.push(`look.json needs colors as #rrggbb: ${COLOR_NAMES.join(", ")}.`);
  else for (const [a, b] of [["paper", "ink"], ["button", "button_text"]]) if (contrast(look.colors[a], look.colors[b]) < 4.5) problems.push(`look.json: ${b} on ${a} is too hard to read (${contrast(look.colors[a], look.colors[b]).toFixed(1)}, it has to be 4.5).`);
  return { look, problems };
}

// ---- the whole check ----
const bytesOf = (base64) => { try { return atob(base64); } catch { return ""; } };
// files: { name: text }, fonts as base64. Returns { problems, nodes, look, texts, said }; no problems = it may be kept. What the words may say is checked by the caller (design-check.mjs).
export function checkDrawing(files, { parse, services = [] }) {
  const all = record(files); const names = Object.keys(all); const problems = []; const D = DRAWN_LIMITS;
  const scripts = names.filter((n) => /^[a-z][a-z0-9-]{0,30}\.js$/.test(n)); const fonts = names.filter((n) => FONT_FILE.test(n));
  const strange = names.filter((n) => !["page.html", "style.css", "look.json", "fonts-licence.txt", ...scripts, ...fonts].includes(n)); if (strange.length) problems.push(`These files do not belong: ${strange.slice(0, 5).map((n) => text(n, 40)).join(", ")}.`);
  for (const need of ["page.html", "style.css", "look.json", "site.js"]) if (typeof all[need] !== "string" || !all[need].trim()) problems.push(`${need} is missing.`);
  if (names.some((n) => typeof all[n] !== "string")) problems.push("Every file has to be text.");
  if (problems.length) return { problems, nodes: [], look: null, texts: [], said: [] };
  const size = (list) => list.reduce((sum, n) => sum + all[n].length, 0);
  if (all["page.html"].length > D.page || all["style.css"].length > D.css || size(scripts) > D.js || size(names) > D.total) problems.push(`Too big. At most ${D.page} characters of page.html, ${D.css} of style.css, ${D.js} of scripts together and ${D.total} for everything.`);
  if (scripts.length > D.scripts || fonts.length > D.fonts) problems.push(`At most ${D.scripts} scripts and ${D.fonts} font files.`);
  for (const font of fonts) { const raw = /^[A-Za-z0-9+/=]*$/.test(all[font]) ? bytesOf(all[font]) : ""; if (!raw.startsWith("wOF2") || raw.length > D.font) problems.push(`${font} is not a woff2 font of at most ${D.font} bytes.`); }
  if (fonts.length && (all["fonts-licence.txt"] ?? "").length < 200 || (all["fonts-licence.txt"] ?? "").length > D.licence) problems.push("fonts-licence.txt has to hold the licence that came with each font.");
  const page = readPage(all["page.html"]); problems.push(...page.problems);
  problems.push(...cssProblems(all["style.css"], fonts));
  const said = []; const linked = new Map();
  for (const script of scripts) { const read = scriptProblems(script, all[script], parse, scripts); problems.push(...read.problems); said.push(...read.said); linked.set(script, read.imports); }
  const reached = new Set(["site.js"]); for (const s of reached) (linked.get(s) ?? []).forEach((i) => reached.add(i)); const alone = scripts.filter((s) => !reached.has(s)); if (alone.length) problems.push(`site.js never uses ${alone.join(", ")}.`);
  if (!/\bdataset\.ready\b/.test(scripts.map((s) => all[s]).join("\n"))) problems.push('site.js has to set document.documentElement.dataset.ready = "yes" once the first picture is drawn.');
  if (!/prefers-reduced-motion/.test(scripts.map((s) => all[s]).join("\n") + all["style.css"])) problems.push("Nothing here respects prefers-reduced-motion.");
  const { look, problems: lookTrouble } = readLook(all["look.json"]); problems.push(...lookTrouble);
  if (look) for (const f of [look.heading_font, look.body_font].filter(Boolean)) if (!new RegExp(`font-family\\s*:\\s*["']?${f}["']?`, "i").test(all["style.css"])) problems.push(`style.css has no @font-face for "${f}".`);
  if (!page.problems.length) {
    const nodes = [...walk(page.nodes)]; const tag = (t) => nodes.filter((n) => n.tag === t).length; const slot = (s) => nodes.filter((n) => n.attrs["data-put"] === s);
    if (tag("h1") !== 1) problems.push("page.html needs exactly one <h1>."); if (tag("main") !== 1) problems.push("page.html needs exactly one <main>.");
    if (slot("form").length !== 1) problems.push("page.html needs exactly one element with data-put=\"form\", where the contact form goes.");
    const strangeSlot = nodes.find((n) => Object.hasOwn(n.attrs, "data-put") && !Object.hasOwn(SLOTS, n.attrs["data-put"])); if (strangeSlot) problems.push(`data-put="${strangeSlot.attrs["data-put"].slice(0, 30)}" is not one of the slots.`);
    if (["phone", "email", "shop", "book", "service"].some((s) => slot(s).some((n) => n.tag !== "a"))) problems.push("The slots phone, email, shop, book and service only work on an <a>.");
    for (const s of ["nav", "phone", "email", "legal"]) if (!slot(s).length) problems.push(`page.html has no data-put="${s}" (${SLOTS[s]}).`);
    const ids = nodes.map((n) => n.attrs.id).filter(Boolean); if (new Set(ids).size < ids.length) problems.push("Two elements in page.html have the same id.");
    const lost = nodes.filter((n) => n.tag === "a" && n.attrs.href?.startsWith("#") && !["#contact", "#top"].includes(n.attrs.href) && !ids.includes(n.attrs.href.slice(1))); if (lost.length) problems.push(`The link ${lost[0].attrs.href} goes nowhere.`);
    if (nodes.some((n) => n.tag === "a" && !n.attrs.href && !["phone", "email", "service", "shop", "book"].includes(n.attrs["data-put"]))) problems.push("A link has no href and is not one of the slots.");
    if (nodes.some((n) => ["canvas", "svg"].includes(n.tag) && !n.attrs["aria-label"] && n.attrs["aria-hidden"] !== "true")) problems.push('Every canvas and svg needs aria-hidden="true", or role="img" and an aria-label that says what it shows.');
    const shown = inside(page.nodes).toLowerCase().replace(/\s+/g, " "); const missing = services.filter((s) => !shown.includes(s.toLowerCase().replace(/\s+/g, " ")) && !slot("service").some((n) => n.attrs["data-name"] === s)); if (missing.length) problems.push(`These services are not on the page: ${missing.slice(0, 4).join(", ")}. Use their exact names.`);
  }
  return { problems: [...new Set(problems)].slice(0, 14), nodes: page.nodes, look, texts: pageTexts(page.nodes), said };
}

// ---- putting the client's own details in ----
// site: { name, phone, email, area, logo: {src, alt}, nav: [{label, href}], shop, book, photos: [{src, alt, caption}], reviews: [{quote, name, detail}], links: [{label, href}], services: [{title, href}] }
const el = (tag, attrs, children = []) => ({ tag, attrs, children });
const has = (node, slot) => node.attrs["data-put"] === slot;
export function fillSlots(nodes, site) {
  const link = (href, node, words) => ({ ...node, attrs: { ...node.attrs, href }, children: words && !inside(node.children).trim() ? [...node.children, words] : node.children });
  const one = (node) => {
    if (typeof node === "string") return [node];
    let n = node;
    if (has(n, "photos")) { if (!site.photos?.length) return []; }
    if (has(n, "reviews") && !site.reviews?.length) return [];
    if (has(n, "links") && !site.links?.length) return [];
    if (has(n, "shop") && !site.shop || has(n, "book") && !site.book) return [];
    if (has(n, "phone")) { if (!site.phone) return []; n = link(`tel:${site.phone.replace(/[^\d+]/g, "")}`, n, site.phone); }
    if (has(n, "email")) { if (!site.email) return []; n = link(`mailto:${site.email}`, n, site.email); }
    if (has(n, "area")) { if (!site.area) return []; n = { ...n, children: [site.area] }; }
    if (has(n, "shop")) n = link("/shop", n, "Shop");
    if (has(n, "book")) n = link("/book", n, "Book");
    if (has(n, "service")) n = link(site.services?.find((s) => s.title === n.attrs["data-name"])?.href || "./services.html", n, n.attrs["data-name"]);
    let children = n.children.flatMap(one);
    if (has(n, "nav")) children = (site.nav ?? []).map((i) => el("a", { href: i.href }, [i.label]));
    if (has(n, "legal")) children = [["Privacy", "/privacy.html"], ["Terms", "/terms.html"], ["Accessibility", "/accessibility.html"]].map(([label, href]) => el("a", { href }, [label]));
    if (has(n, "logo") && site.logo?.src) children = [el("img", { src: site.logo.src, alt: site.logo.alt || site.name || "" })];
    if (has(n, "photos")) children = [...children, ...site.photos.map((p) => el("figure", {}, [el("img", { src: p.src, alt: p.alt || "", loading: "lazy", decoding: "async" }), ...(p.caption ? [el("figcaption", {}, [p.caption])] : [])]))];
    if (has(n, "reviews")) children = [...children, ...site.reviews.map((r) => el("figure", {}, [el("blockquote", {}, [r.quote]), el("figcaption", {}, [r.detail ? `${r.name}, ${r.detail}` : r.name])]))];
    if (has(n, "links")) children = [...children, ...site.links.map((l) => el("a", { href: l.href, target: "_blank", rel: "noopener noreferrer nofollow" }, [l.label]))];
    return [{ ...n, attrs: has(n, "form") ? { ...n.attrs, id: "contact" } : n.attrs, children }];
  };
  return nodes.flatMap(one);
}
VOID.add("img");

const PHOTO = /^\.\/gallery\/[a-z0-9][a-z0-9._-]{0,80}\.(?:jpe?g|png|webp)$/i; const LOGO = /^\.?\/brand\/logo\.[a-z0-9]{2,5}(?:\?[\w=.-]*)?$/i; const PAGES = { home: ["Home", "./index.html"], services: ["Services", "./services.html"], about: ["About", "./about.html"], contact: ["Contact", "./contact.html"] };
// The builder's own settings file (site.config.js), read into what the slots need. The same limits as the normal template's app.js.
export function siteFacts(config, { pageIds = ["home", "services", "contact"], parts = {} } = {}) {
  const c = record(config); const business = record(c.business); const items = (v) => (Array.isArray(record(v).items) ? v.items : []); const shop = Boolean(parts?.app && parts.shop); const book = Boolean(parts?.app && parts.book);
  const nav = ["home", "services", "about"].filter((id) => pageIds.includes(id)).map((id) => ({ label: PAGES[id][0], href: PAGES[id][1] })); if (shop) nav.push({ label: "Shop", href: "/shop" }); if (book) nav.push({ label: "Book", href: "/book" }); nav.push({ label: "Contact", href: PAGES.contact[1] });
  const logo = record(record(c.brand).logo);
  return {
    name: text(business.name, 120), phone: text(business.phone, 40), email: /^[^\s@<>"']+@[^\s@<>"']+$/.test(business.email ?? "") ? business.email : "", area: text(business.serviceArea, 200), logo: LOGO.test(logo.src ?? "") ? { src: logo.src, alt: text(logo.alt, 160) } : null, nav, shop, book,
    photos: items(c.gallery).filter((p) => PHOTO.test(p?.src ?? "")).slice(0, 12).map((p) => ({ src: p.src, alt: text(p.alt, 160), caption: text(p.caption, 160) })),
    reviews: items(c.reviews).filter((r) => text(r?.quote) && text(r?.name)).slice(0, 6).map((r) => ({ quote: text(r.quote, 400), name: text(r.name, 60), detail: text(r.detail, 80) })),
    links: items(c.creatorLinks).filter((l) => /^https:\/\/[^\s"'<>]+$/.test(l?.href ?? l?.url ?? "") && text(l?.label)).slice(0, 8).map((l) => ({ label: text(l.label, 60), href: l.href ?? l.url })),
    services: (Array.isArray(c.services) ? c.services : []).map((s) => ({ title: text(s?.title, 120), href: /^\/[\w./-]+$/.test(s?.page ?? "") ? s.page : "" })),
  };
}

// The colors and letters of the drawing under the names our own parts and the other pages use (form, chat, services page). root: how strongly it says so; the normal template has rules of its own to win from.
const triple = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");
export const isDark = (look) => light(look.colors.paper) < light(look.colors.ink);
export function lookStyle(look, root = ":root") {
  const c = look.colors; const mix = (part) => `color-mix(in srgb, ${c.ink} ${part}%, ${c.paper})`; const letters = (f) => `"${f}",system-ui,sans-serif`;
  return `${root}{--bg:${c.paper};--bg-top:${c.paper};--bg-deep:${c.paper};--surface:${c.paper};--ink:${triple(c.ink)};--paper:${triple(c.paper)};--glow-a:${triple(c.accent)};--glow-b:${triple(c.accent)};--text:${c.ink};--text-soft:${mix(88)};--muted:${mix(76)};--nav:${mix(84)};--meta:${mix(76)};--foot:${mix(76)};--faint:${mix(72)};--em:${c.ink};--line:${mix(22)};--panel:${mix(5)};--tint:${mix(4)};--ghost:${mix(8)};--glass:${c.paper};--header-bg:${c.paper};--accent:${c.accent};--accent-2:${c.accent};--button-start:${c.button};--button-end:${c.button};--on-button:${c.button_text};--display:${letters(look.heading_font)};--body-font:${letters(look.body_font)};font-family:var(--body-font)}`;
}
// For the client's other pages (services, contact, legal, a service or a town): added at the end of the template's own styles.css, so every page has it. The two font families come from the drawing.
export function pagesStyle(files, look) {
  const faces = (files["style.css"].match(/@font-face\s*\{[^{}]*\}/g) ?? []).filter((f) => [look.heading_font, look.body_font].some((n) => new RegExp(`font-family\\s*:\\s*["']?${n}["']?\\s*[;}]`, "i").test(f))).map((f) => f.replace(/url\(\s*["']?\.?\/?([a-z0-9-]+\.woff2)["']?\s*\)/gi, 'url("./drawn/$1")'));
  return `\n/* The colors and letters of this client's own drawing. */\n${faces.join("\n")}\n${lookStyle(look, "html:root:root:root:root")}\nhtml:root .ambient{display:none}html:root:root h1,html:root:root h2,html:root:root h3{font-family:var(--display)}\n`;
}
// One page of ours around the drawing. talksTo: the addresses the form, the visitor counter and the chat may reach; nothing else can be reached from this page.
export function drawnDocument(files, nodes, site, { look, talksTo = [], lang = "en", title = look.title, description = look.description, ours = ["./lead-form.js", "./analytics.js", "./assistant.js"] }) {
  const reach = [...new Set(talksTo.flatMap((u) => { try { const url = new URL(u); return url.protocol === "https:" ? [url.origin] : []; } catch { return []; } }))];
  const policy = `default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'${reach.map((r) => ` ${r}`).join("")}; frame-src https://challenges.cloudflare.com; form-action 'self'; base-uri 'none'; object-src 'none'`;
  return `<!doctype html>
<html lang="${quote(lang)}">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${policy}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="${look.colors.paper}" />
    <title>${escape(title)}</title>
    <meta name="description" content="${quote(description)}" />
    <link rel="stylesheet" href="./drawn/look.css" />
    <link rel="stylesheet" href="./drawn/style.css" />
  </head>
  <body data-page="home" id="top">
    <a class="skip-link" href="#main-content">Skip to content</a>
${writePage(fillSlots(nodes, site)).replace(/<main(?=[ >])/, '<main id="main-content"').replace(/(<main id="main-content"[^>]*) id="[^"]*"/, "$1")}
    <script type="module" src="./drawn/site.js"></script>
${ours.map((src) => `    <script type="module" src="${src}"></script>`).join("\n")}
  </body>
</html>
`;
}
const OURS = ".skip-link{position:absolute;left:-9999px}.skip-link:focus{left:12px;top:12px;z-index:99;padding:12px 16px;background:var(--text);color:var(--bg)}.primary-button{min-height:48px;padding:0 1.4rem;border-radius:var(--form-round,8px);background:var(--button-start);color:var(--on-button);font:inherit;font-weight:700}[data-put=logo] img{max-width:100%;height:auto}\n";
// A rule of the drawing for every button or heading must not reach into our chat window (assistant.js, which brings its own style). The drawing stands in a layer, so this wins over all of it.
const CHAT = "[class^=nxq-ask],[class^=nxq-ask] :where(*){all:revert}[class^=nxq-ask][hidden]{display:none}\n";
// Every file of the drawing as it goes into the client's website, in a folder of its own. text files as text, fonts as base64.
export function drawnFiles(files, look) {
  return [{ path: "drawn/look.css", text: `@layer base, drawing;\n@layer base {\n${lookStyle(look)}\n${OURS}}\n${CHAT}` }, ...Object.keys(files).filter((n) => !["page.html", "look.json"].includes(n)).map((n) => (FONT_FILE.test(n) ? { path: `drawn/${n}`, base64: files[n] } : { path: `drawn/${n}`, text: n === "style.css" ? `@layer base, drawing;\n@layer drawing {\n${files[n]}\n}\n` : files[n] }))];
}
