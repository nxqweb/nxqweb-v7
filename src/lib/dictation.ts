// Long dictation with the speech-to-text that is already inside the visitor's browser: free, no key, no server of ours. For several minutes of talking, so it
// keeps going after the short pauses at which browsers stop listening on their own.
// Privacy, said on the screen too: we never receive or keep the sound, only the words. Some browsers send the sound to their maker (Google, Apple) to turn it into words.
// Browsers without it (Firefox today) or pages that may not use the microphone get "none" or "blocked", and the screen explains the microphone key on the keyboard instead.

export type DictationProblem = "blocked" | "no_microphone" | "no_internet" | "language" | "stopped";
export type DictationHandlers = {
  onText: (text: string) => void; // finished words, once each
  onHearing: (text: string) => void; // words still being worked out, replaced all the time
  onStop: (problem: DictationProblem | null) => void; // called exactly once per start
};
export type Dictation = { stop: () => void };

type Alternative = { transcript: string };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<ArrayLike<Alternative> & { isFinal: boolean }> };
export type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((event: RecognitionEvent) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
};
export type RecognitionMaker = new () => Recognition;
type SpeechWindow = { SpeechRecognition?: RecognitionMaker; webkitSpeechRecognition?: RecognitionMaker; isSecureContext?: boolean; document?: unknown };
type PolicyDocument = { permissionsPolicy?: { allowsFeature: (name: string) => boolean }; featurePolicy?: { allowsFeature: (name: string) => boolean } };

export function dictationSupport(scope: SpeechWindow): { state: "ready" | "none" | "blocked"; maker: RecognitionMaker | null } {
  const maker = scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
  if (!maker) return { state: "none", maker: null };
  const page = scope.document as PolicyDocument | undefined;
  const policy = page?.permissionsPolicy ?? page?.featurePolicy;
  let allowed = scope.isSecureContext !== false;
  try { if (policy && !policy.allowsFeature("microphone")) allowed = false; } catch { /* cannot be asked: the browser decides when it starts */ }
  return allowed ? { state: "ready", maker } : { state: "blocked", maker: null };
}

const problems: Record<string, DictationProblem> = { "not-allowed": "blocked", "service-not-allowed": "blocked", "audio-capture": "no_microphone", network: "no_internet", "language-not-supported": "language" };
const maxMinutes = 15; // a forgotten microphone does not listen all day
const emptyRoundsAllowed = 6; // about how many silent rounds in a row before it stops by itself

export function startDictation(maker: RecognitionMaker, handlers: DictationHandlers, options: { lang?: string; android?: boolean; now?: () => number } = {}): Dictation {
  const now = options.now ?? Date.now;
  const startedAt = now();
  let wanted = true;
  let done = false;
  let emptyRounds = 0;
  let current: Recognition | null = null;
  let unfinished = ""; // words the browser was still working out: kept if it stops before calling them finished
  const keepUnfinished = () => { if (unfinished) handlers.onText(unfinished); unfinished = ""; };
  const finish = (problem: DictationProblem | null) => {
    if (done) return;
    keepUnfinished();
    done = true; wanted = false;
    handlers.onHearing("");
    handlers.onStop(problem);
  };
  const listen = () => {
    const recognition = new maker();
    current = recognition;
    let taken = 0; // how many finished results of this round were already handed over
    let heard = false;
    let problem: DictationProblem | null = null;
    recognition.lang = options.lang || "en-US";
    // Chrome on Android repeats earlier words when it listens without a break, so there each sentence is its own round.
    recognition.continuous = !options.android;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      if (done) return;
      let hearing = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? "";
        if (!result.isFinal) { hearing += text; continue; }
        if (i < taken) continue;
        taken = i + 1;
        if (text.trim()) { heard = true; handlers.onText(text.trim()); }
      }
      unfinished = hearing.trim();
      handlers.onHearing(unfinished);
    };
    recognition.onerror = (event) => { if (event.error in problems) problem = problems[event.error]; };
    recognition.onend = () => {
      if (done || current !== recognition) return;
      emptyRounds = heard || unfinished ? 0 : emptyRounds + 1;
      keepUnfinished();
      if (problem) finish(problem);
      else if (!wanted) finish(null);
      else if (emptyRounds >= emptyRoundsAllowed || now() - startedAt > maxMinutes * 60_000) finish("stopped");
      else listen();
    };
    try { recognition.start(); } catch { finish("stopped"); }
  };
  listen();
  return {
    // The browser hands over the last words after stop(), then says it ended. If it never says so, the button must still work.
    stop: () => {
      if (done) return;
      wanted = false;
      try { current?.stop(); } catch { /* already stopped */ }
      setTimeout(() => finish(null), 1500);
    },
  };
}

// Adds newly spoken words to what is already in the box, with one space or a new line in between.
export function addSpoken(box: string, spoken: string): string {
  const words = spoken.trim();
  if (!words) return box;
  return box && !/\s$/.test(box) ? `${box} ${words}` : box + words;
}

// What the page says when the microphone stops by itself.
export const problemWords: Record<DictationProblem, string> = {
  blocked: "The microphone is blocked for this page. Allow it in your browser's address bar, or use the microphone key on your keyboard.",
  no_microphone: "No microphone was found. Plug one in, or type instead.",
  no_internet: "Your browser needs the internet to turn speech into words, and it could not connect. Everything you said so far is in the box. You can also use the microphone key on your keyboard.",
  language: "Your browser cannot write down this language yet. Use the microphone key on your keyboard, or type instead.",
  stopped: "It got quiet, so the microphone switched itself off. Press Start talking to go on.",
};
