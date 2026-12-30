import { enoughForPage, MAX_DETAIL_TEXT, MIN_DETAIL_WORDS, serviceDetailsFromText, serviceDetailsToText, wordCount } from "../../supabase/functions/_shared/service-pages.mjs";

// One box per service the client typed. A service with enough in its box gets its own page on the website (Growth and up), made only from these words.
// Everything is kept as one text (a line per service), so the draft, the signed report and the builder read it the same way: supabase/functions/_shared/service-pages.mjs.
export function ServiceDetailsFields({ services, value, onChange }: { services: string[]; value: string; onChange: (next: string) => void }) {
  const details = serviceDetailsFromText(value);
  const wordsFor = (name: string) => details[Object.keys(details).find((key) => key.toLowerCase() === name.toLowerCase()) ?? ""] ?? "";
  const change = (name: string, words: string) => {
    const others = Object.entries(details).filter(([key]) => key.toLowerCase() !== name.toLowerCase());
    onChange(serviceDetailsToText({ ...Object.fromEntries(others), [name]: words }));
  };
  if (services.length === 0) return <p className="subtle">Type your services above first, then a box for each one shows up here.</p>;
  return (
    <div className="service-details" data-testid="service-details">
      <p className="subtle">Tell people what is included, how it works, how long it takes and what to expect. Write at least {MIN_DETAIL_WORDS} words and that service gets its own page, which gives Google and AI assistants something real to show. Leave a box empty and the service simply stays on your Services page.</p>
      {services.map((name, index) => {
        const words = wordsFor(name);
        const missing = MIN_DETAIL_WORDS - wordCount(words);
        return (
          <div key={name}>
            <label className="auth-label" htmlFor={`service-detail-${index}`}>{name}</label>
            <textarea aria-describedby={`service-detail-note-${index}`} id={`service-detail-${index}`} maxLength={MAX_DETAIL_TEXT} onChange={(event) => change(name, event.target.value)} rows={5} placeholder="Example: We check the whole roof, not only the leak. Most repairs take one day. You get photos before and after, and a written price before we start." value={words} />
            <p className="subtle" id={`service-detail-note-${index}`}>{enoughForPage(words) ? "✓ This service gets its own page." : words.trim() ? `${missing} more ${missing === 1 ? "word" : "words"} for its own page.` : "No page of its own yet."}</p>
          </div>
        );
      })}
    </div>
  );
}
