import { hasAnswerWord, toggleAnswerWord } from "../lib/setupWizard";

// One-tap answers above a text box. Tapping adds the word to the box, tapping again takes it out; the client can still type anything they like.
export function AnswerChips({ label, words, value, onChange }: { label: string; words: string[]; value: string; onChange: (next: string) => void }) {
  return (
    <div className="answer-chips" role="group" aria-label={label}>
      {words.map((word) => {
        const on = hasAnswerWord(value, word);
        return <button aria-pressed={on} className={on ? "answer-chip active" : "answer-chip"} key={word} onClick={() => onChange(toggleAnswerWord(value, word))} type="button">{word}</button>;
      })}
    </div>
  );
}
