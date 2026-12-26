// Website Q&A assistant widget for client sites. Self-contained on purpose (one file, its own styles, no libraries). It only starts when the builder wrote
// `assistant: { enabled: true, ... }` into the client's site.config.js, which it does only for a client who turned "My assistant" on (docs/SITE_ASSISTANT_PLAN.md).
// Every other client site shows nothing and makes no request.
//
// What it does: a small "Ask a question" button; the panel sends the visitor's question to the answer function and shows the business's own answer, or says
// it is not sure and points to the contact form. For a business that switched AI answers on, the server says so when the panel opens: the panel then tells the visitor it is an
// AI helper, marks each AI answer, and sends the visitor's own last two questions along so "how much is that?" can be understood. Nothing is kept in the browser. Answers are shown with textContent only, so nothing a server returns can inject markup. The site's strict
// Content-Security-Policy (script-src 'self') is respected: no inline scripts, no third-party code.

const DEFAULT_GREETING = "Hi! Ask me a question about our business.";
const DEFAULT_TITLE = "Ask a question";
const UNAVAILABLE = "Sorry, the assistant is not available right now.";
const SWITCHED_OFF = "The assistant is not available at the moment. Please use the contact form and we will get back to you.";
const LOOKING = "Looking for an answer";
const TOO_MANY = "That is a lot of questions for now. Please try again later.";
const NOTE = "Please do not type phone numbers or email addresses here.";
const AI_NOTE = "This is an AI helper, not a person, and it can be wrong. Please do not type phone numbers or email addresses here.";
const TIMEOUT_MS = 25000; // an AI answer can take a while
const PASS_WAIT_MS = 2200; // a new chat pass counts after two seconds

const STYLE = `
.nxq-ask-launch{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:max(16px,env(safe-area-inset-bottom));z-index:60;min-height:48px;padding:0 18px;border-radius:var(--r-button,999px);border:1px solid var(--line,rgba(255,255,255,.2));background:linear-gradient(135deg,var(--button-start,#94ebc7),var(--button-end,#9dc9ff));color:var(--on-button,#06101a);font:inherit;font-weight:750;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.nxq-ask-launch:focus-visible,.nxq-ask-panel button:focus-visible,.nxq-ask-panel input:focus-visible,.nxq-ask-panel a:focus-visible{outline:3px solid var(--text,#fff);outline-offset:2px}
.nxq-ask-panel{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(max(16px,env(safe-area-inset-bottom)) + 60px);z-index:61;width:min(380px,calc(100vw - 32px));max-height:min(560px,calc(100vh - 110px));display:flex;flex-direction:column;overflow:hidden;border-radius:min(var(--r-card,20px),26px);border:1px solid var(--line,rgba(255,255,255,.2));background:var(--surface,#10151c);color:var(--text,#f3f6fa);box-shadow:0 20px 50px rgba(0,0,0,.45)}
.nxq-ask-panel[hidden]{display:none}
@media (prefers-reduced-motion:no-preference){.nxq-ask-panel:not([hidden]){animation:nxq-ask-in .22s ease-out}@keyframes nxq-ask-in{from{opacity:0;transform:translateY(10px)}}}
.nxq-ask-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-bottom:1px solid var(--line,rgba(255,255,255,.2))}
.nxq-ask-head h2{margin:0;font-size:1.05rem;font-family:var(--display,inherit);letter-spacing:normal;line-height:1.3;text-align:start}
.nxq-ask-close{min-width:44px;min-height:44px;border:0;background:transparent;color:inherit;font:inherit;font-size:1.3rem;cursor:pointer;border-radius:12px}
.nxq-ask-log{flex:1;overflow-y:auto;padding:14px 16px;display:flex;flex-direction:column;gap:10px}
.nxq-ask-msg{margin:0;padding:10px 12px;border-radius:min(var(--r-small,14px),14px);max-width:92%;line-height:1.45;overflow-wrap:anywhere}
.nxq-ask-msg.bot{background:var(--tint,rgba(255,255,255,.07));align-self:flex-start}
.nxq-ask-msg.you{background:linear-gradient(135deg,var(--button-start,#94ebc7),var(--button-end,#9dc9ff));color:var(--on-button,#06101a);align-self:flex-end}
.nxq-ask-by{display:block;margin-top:6px;font-size:.78rem;color:var(--text,#f3f6fa)}
.nxq-ask-ideas{display:flex;flex-wrap:wrap;gap:8px}
.nxq-ask-ideas button{min-height:44px;padding:8px 14px;border-radius:min(var(--r-button,22px),22px);border:1px solid var(--line,rgba(255,255,255,.3));background:transparent;color:inherit;font:inherit;font-size:.92rem;text-align:start;cursor:pointer}
.nxq-ask-ideas button:hover{background:var(--tint,rgba(255,255,255,.07))}
.nxq-ask-contact{display:inline-block;margin-top:8px;font-weight:700;color:inherit}
.nxq-ask-form{display:flex;gap:8px;padding:12px 16px 16px;border-top:1px solid var(--line,rgba(255,255,255,.2))}
.nxq-ask-form input[type=text]{flex:1;min-width:0;min-height:44px;padding:0 12px;border-radius:min(var(--r-small,12px),12px);border:1px solid var(--line,rgba(255,255,255,.3));background:var(--bg,#0b0f14);color:var(--text,#f3f6fa);font:inherit}
.nxq-ask-form button{min-height:44px;padding:0 16px;border-radius:min(var(--r-button,12px),22px);border:0;background:linear-gradient(135deg,var(--button-start,#94ebc7),var(--button-end,#9dc9ff));color:var(--on-button,#06101a);font:inherit;font-weight:750;cursor:pointer}
.nxq-ask-form button[disabled]{opacity:.6;cursor:progress}
.nxq-ask-note{margin:0;padding:0 16px 12px;font-size:.8rem;text-align:start}
.nxq-ask-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.nxq-ask-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (max-width:480px){.nxq-ask-panel{right:8px;left:8px;width:auto;bottom:calc(max(12px,env(safe-area-inset-bottom)) + 60px)}}
`;

function el(tag, attrs = {}, text = "") {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text) node.textContent = text;
  return node;
}

// options: { endpoint, formKey, title, greeting, contactHref, fetchImpl, root }. Returns { open, close, destroy } (used by tests and the page).
export function mountAssistant(options = {}) {
  const endpoint = typeof options.endpoint === "string" ? options.endpoint.trim() : "";
  const formKey = typeof options.formKey === "string" ? options.formKey.trim() : "";
  if (!endpoint || !formKey || !/^https:\/\//i.test(endpoint) && !options.allowInsecureEndpoint) return null;
  const doc = options.root?.ownerDocument || document;
  const root = options.root || doc.body;
  if (root.querySelector("[data-nxq-assistant]")) return null; // already on this page: a second copy would duplicate ids and the button
  const doFetch = options.fetchImpl || fetch.bind(globalThis);
  const title = String(options.title || DEFAULT_TITLE).slice(0, 60);
  // v2 (multi-page): the contact form lives on the Contact page, so a link may be "#contact" or "./contact.html#contact" and nothing else.
  const contactHref = typeof options.contactHref === "string" && /^(?:\.\/contact\.html)?#[A-Za-z0-9_-]+$/.test(options.contactHref) ? options.contactHref : "#contact";
  let greeting = String(options.greeting || DEFAULT_GREETING).slice(0, 200);

  const style = el("style", { "data-nxq-assistant": "" }, STYLE);
  const launcher = el("button", { type: "button", class: "nxq-ask-launch", "aria-expanded": "false", "aria-controls": "nxq-ask-panel" }, title);
  const panel = el("section", { id: "nxq-ask-panel", class: "nxq-ask-panel", role: "dialog", "aria-label": title, hidden: "" });
  const head = el("div", { class: "nxq-ask-head" });
  const heading = el("h2", {}, title);
  const closeButton = el("button", { type: "button", class: "nxq-ask-close", "aria-label": "Close" }, "×");
  head.append(heading, closeButton);
  const log = el("div", { class: "nxq-ask-log", role: "log", "aria-live": "polite", "aria-label": "Conversation" });
  const form = el("form", { class: "nxq-ask-form", autocomplete: "off" });
  const label = el("label", { for: "nxq-ask-input", class: "nxq-ask-sr" }, "Your question");
  const input = el("input", { id: "nxq-ask-input", name: "question", type: "text", maxlength: "300", required: "", placeholder: "Type your question", autocomplete: "off" });
  const trap = el("input", { name: "company_website", class: "nxq-ask-hp", tabindex: "-1", autocomplete: "off", "aria-hidden": "true" });
  const send = el("button", { type: "submit" }, "Ask");
  form.append(label, input, trap, send);
  const note = el("p", { class: "nxq-ask-note" }, NOTE);
  panel.append(head, log, form, note);
  root.append(style, launcher, panel);

  let opened = false;
  let greeted = false;
  let busy = false;
  let unavailable = false;
  let pass; // only set while the business has AI answers on
  const asked = []; // the visitor's own questions in this chat, never stored

  function contactLink(question = "") {
    const link = el("a", { class: "nxq-ask-contact", href: contactHref }, "Go to the contact form");
    link.addEventListener("click", () => {
      // The question comes along, so the visitor does not have to type it twice. Whatever they already wrote in the form stays.
      const box = doc.querySelector('#nxq-lead-form textarea[name="message"]');
      if (box && !box.value.trim() && question) box.value = question;
      close(false);
    });
    return link;
  }

  function add(kind, text, withContact = false, question = "") {
    const message = el("p", { class: `nxq-ask-msg ${kind}` }, text);
    if (withContact) message.append(doc.createElement("br"), contactLink(question));
    log.append(message);
    log.scrollTop = log.scrollHeight;
    return message;
  }

  async function post(body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await doFetch(endpoint, { method: "POST", credentials: "omit", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ form_key: formKey, ...body }), signal: controller.signal });
      let data = null;
      try { data = await response.json(); } catch { data = null; }
      return { status: response.status, data };
    } finally { clearTimeout(timer); }
  }

  // Questions the business has an answer for, one tap each.
  function showIdeas(ideas) {
    const row = el("div", { class: "nxq-ask-ideas" });
    for (const idea of ideas.filter((item) => typeof item === "string" && item.trim()).slice(0, 3)) {
      const button = el("button", { type: "button" }, idea.trim().slice(0, 160));
      button.addEventListener("click", () => { if (!busy) void ask(button.textContent); });
      row.append(button);
    }
    if (row.childElementCount) log.append(row);
  }

  // The default greeting shows at once; the business's own greeting replaces it when it arrives. If the site says the assistant is switched off (or the form is gone),
  // the panel says so and the box is disabled, instead of inviting a question it cannot answer. A network problem is not "off": the default greeting stays.
  async function greetOnce() {
    if (greeted) return;
    greeted = true;
    const first = add("bot", greeting);
    try {
      const result = await post({ action: "config" });
      if (result.data?.ok === true && typeof result.data.greeting === "string" && result.data.greeting.trim()) first.textContent = result.data.greeting.trim().slice(0, 200);
      if (result.data?.ok === true && result.data.ai === true && typeof result.data.pass === "string") { pass = result.data.pass; note.textContent = AI_NOTE; }
      if (result.data?.ok === true && Array.isArray(result.data.ideas) && !asked.length) showIdeas(result.data.ideas);
      if (result.status === 404 || result.data?.ok === false) {
        first.textContent = SWITCHED_OFF;
        first.append(doc.createElement("br"), contactLink());
        input.disabled = true;
        send.disabled = true;
        unavailable = true;
      }
    } catch { /* the default greeting is fine */ }
  }

  function open() {
    if (opened) return;
    opened = true;
    panel.hidden = false;
    launcher.setAttribute("aria-expanded", "true");
    void greetOnce();
    input.focus();
  }
  function close(returnFocus = true) {
    if (!opened) return;
    opened = false;
    panel.hidden = true;
    launcher.setAttribute("aria-expanded", "false");
    if (returnFocus) launcher.focus();
  }

  launcher.addEventListener("click", () => (opened ? close() : open()));
  closeButton.addEventListener("click", () => close());
  panel.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } });

  async function sendQuestion(question, retry = true) {
    const earlier = asked.slice(-2);
    const result = await post({ action: "ask", question, company_website: trap.value, ...(pass ? { pass, ...(earlier.length ? { earlier } : {}) } : {}) });
    // The chat was open for hours or the connection changed: the server hands out a new pass, and the question goes out once more.
    if (!retry || !pass || typeof result.data?.new_pass !== "string") return result;
    pass = result.data.new_pass;
    await new Promise((resolve) => setTimeout(resolve, PASS_WAIT_MS));
    return sendQuestion(question, false);
  }

  async function ask(question) {
    if (busy || unavailable || !question) return;
    busy = true;
    send.disabled = true;
    log.querySelector(".nxq-ask-ideas")?.remove();
    add("you", question);
    const waiting = add("bot", LOOKING);
    waiting.setAttribute("aria-busy", "true");
    try {
      const { status, data } = await sendQuestion(question);
      waiting.remove();
      if (status === 429) add("bot", TOO_MANY, true, question);
      else if (data?.ok === true && data.matched === true && typeof data.answer === "string") {
        const answer = add("bot", data.answer.slice(0, 600));
        if (data.ai === true) answer.append(el("small", { class: "nxq-ask-by" }, "Answered by AI"));
      } else if (data?.ok === true && typeof data.message === "string") add("bot", data.message, true, question);
      else add("bot", UNAVAILABLE, true, question);
    } catch {
      waiting.remove();
      add("bot", UNAVAILABLE, true, question);
    } finally {
      asked.push(question);
      busy = false;
      if (!unavailable) send.disabled = false;
      const active = doc.activeElement;
      if (opened && !unavailable && (active === doc.body || active === input || panel.contains(active))) input.focus();
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (busy || unavailable || !question) return;
    input.value = "";
    void ask(question);
  });

  return { open, close, destroy() { style.remove(); launcher.remove(); panel.remove(); } };
}

// On a client site: start only when the builder turned it on in site.config.js. Failing to load the config module simply means no assistant.
async function start() {
  try {
    const configUrl = "./site.config.js"; // a variable so a bundler (the test page) does not try to resolve it; on a real site the browser loads it next to this file
    const { siteConfig } = await import(/* @vite-ignore */ configUrl);
    const config = siteConfig?.assistant || {};
    if (config.enabled !== true) return;
    mountAssistant({ endpoint: config.endpoint, formKey: config.formKey || siteConfig?.leads?.formKey, title: config.title, greeting: config.greeting, contactHref: document.getElementById("contact") ? "#contact" : "./contact.html#contact" });
  } catch { /* no assistant */ }
}
if (typeof document !== "undefined" && !globalThis.__NXQ_ASSISTANT_NO_AUTOSTART) void start();
