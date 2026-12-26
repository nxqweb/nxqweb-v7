// The email just used to sign up, kept for this browser tab only, so "send it again" does not ask for it twice. It never goes into an address.
const KEY = "nxq-signup-email";
export function rememberSignupEmail(email: string) { try { window.sessionStorage.setItem(KEY, email.slice(0, 320)); } catch { /* they can type it */ } }
export function signupEmail() { try { return window.sessionStorage.getItem(KEY) ?? ""; } catch { return ""; } }
