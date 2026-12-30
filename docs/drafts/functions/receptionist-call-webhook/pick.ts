// Which phone company answers. The real one needs no code change to be chosen: the name in the settings and the assistant that the owner's "Set up the phone side" button created.
import { providers, type VoiceProvider } from "./provider.ts";
import { telnyxProvider } from "./telnyx.ts";

// assistantId "" is enough to check a signature; without a real one no call is answered by the assistant (the caller gets a busy line).
export function pickProvider(name: string, options: { assistantId: string; toolUrl: string; ask?: typeof fetch }): VoiceProvider | null {
  if (name === "telnyx") return telnyxProvider(options);
  return Object.hasOwn(providers, name) ? providers[name] : null;
}
