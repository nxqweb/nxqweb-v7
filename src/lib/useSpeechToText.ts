// Turns one spoken phrase into text with the browser's own speech-to-text. Free: no server and no AI bill. Nothing is recorded or kept by the store;
// the browser (for example Chrome or Safari) does the listening and may use its maker's speech service. Where it is missing or not allowed, supported is false.
import { useCallback, useEffect, useRef, useState } from "react";

type SpeechEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognizer = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; abort: () => void; onresult: ((event: SpeechEvent) => void) | null; onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null };
type Policy = { allowsFeature: (name: string) => boolean };

function recognizerClass(): (new () => Recognizer) | null {
  if (typeof window === "undefined") return null;
  const found = window as unknown as { SpeechRecognition?: new () => Recognizer; webkitSpeechRecognition?: new () => Recognizer };
  const page = document as unknown as { permissionsPolicy?: Policy; featurePolicy?: Policy };
  const policy = page.permissionsPolicy || page.featurePolicy;
  if (policy && !policy.allowsFeature("microphone")) return null; // the site's own header switches the microphone off
  return found.SpeechRecognition || found.webkitSpeechRecognition || null;
}

export function speechProblem(error: string): string {
  if (error === "aborted") return "";
  if (error === "no-speech") return "Didn't catch that. Tap the microphone and try again, or type it.";
  if (error === "not-allowed") return "The microphone is blocked for this page. You can type instead.";
  return "Talking doesn't work in this browser right now. You can type instead.";
}

export function useSpeechToText(onText: (text: string) => void) {
  const [supported] = useState(() => recognizerClass() !== null);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const running = useRef<Recognizer | null>(null);
  const deliver = useRef(onText);
  useEffect(() => { deliver.current = onText; });
  useEffect(() => () => { const now = running.current; running.current = null; now?.abort(); }, []);

  const stop = useCallback(() => running.current?.stop(), []);
  const start = useCallback(() => {
    const Speech = recognizerClass();
    if (!Speech || running.current) return;
    const speech = new Speech();
    speech.lang = navigator.language || "en-US";
    speech.interimResults = true; // words appear while the shopper talks
    speech.continuous = false; // stops by itself after the phrase
    speech.onresult = (event) => { if (running.current === speech) deliver.current(Array.from(event.results, (result) => result[0].transcript).join(" ").replace(/\s+/g, " ").trim()); };
    speech.onerror = (event) => { if (running.current === speech) setProblem(speechProblem(event.error)); };
    speech.onend = () => { if (running.current === speech) { running.current = null; setListening(false); } };
    running.current = speech;
    setProblem("");
    try { speech.start(); setListening(true); } catch { running.current = null; setProblem(speechProblem("start")); }
  }, []);
  return { supported, listening, problem, start, stop };
}
