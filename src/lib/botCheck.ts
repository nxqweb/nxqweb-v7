// The invisible "are you a person" check (Cloudflare Turnstile) for forms on our own site. It does nothing until VITE_TURNSTILE_SITE_KEY is set in the build,
// so every form behaves as before until the owner has made the key. Most visitors never see it; a doubtful one gets a small box at the bottom of the screen.
type Turnstile = { render: (box: HTMLElement, options: Record<string, unknown>) => string; remove: (id: string) => void };
declare global { interface Window { turnstile?: Turnstile } }

const siteKey = (import.meta.env?.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || "";
const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const loadTimeoutMs = 8_000;
const answerTimeoutMs = 60_000; // long enough for someone who has to tick the box
let loading: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => { loading = null; script.remove(); reject(new Error("The bot check did not load.")); };
    const timer = window.setTimeout(fail, loadTimeoutMs);
    script.src = scriptUrl;
    script.async = true;
    script.onload = () => { window.clearTimeout(timer); if (window.turnstile) resolve(window.turnstile); else fail(); };
    script.onerror = () => { window.clearTimeout(timer); fail(); };
    document.head.appendChild(script);
  });
  return loading;
}

// A fresh one-use token, or "" when the check is not set up or could not run. The server decides what a missing token means.
export async function botCheckToken(): Promise<string> {
  if (!siteKey) return "";
  try {
    const turnstile = await loadTurnstile();
    const box = document.createElement("div");
    box.className = "nxq-bot-check";
    document.body.appendChild(box);
    let id = "";
    try {
      return await new Promise<string>((resolve) => {
        const timer = window.setTimeout(() => resolve(""), answerTimeoutMs);
        const done = (token: string) => { window.clearTimeout(timer); resolve(token); };
        id = turnstile.render(box, { sitekey: siteKey, appearance: "interaction-only", callback: done, "error-callback": () => { done(""); return true; }, "timeout-callback": () => done("") });
      });
    } finally {
      if (id) turnstile.remove(id);
      box.remove();
    }
  } catch {
    return "";
  }
}

// For signup, login and password reset: spread into the call's `options`. Empty until the check is set up.
export async function authBotCheck(): Promise<{ captchaToken?: string }> {
  const captchaToken = await botCheckToken();
  return captchaToken ? { captchaToken } : {};
}
